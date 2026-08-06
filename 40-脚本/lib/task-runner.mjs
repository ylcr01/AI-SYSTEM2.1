import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { buildContext } from './context-builder.mjs';
import { captureBaseline, computeChangeSet, normalizeScope, assertChangeSetWithinScope, userChangesRemainIsolated } from './git-state.mjs';
import { classifyTask, reclassifyFromChangeSet, determineEvidenceRequirements, evaluateDeliveryEligibility, canRerunVerification } from './task-policy.mjs';
import { createEvidence, evidenceSummary } from './evidence.mjs';
import { planChecks, executeCheckPlan, loadChecks } from './check-planner.mjs';
import { createBudget } from './verification-budget.mjs';
import { buildReviewPackage, validateReviewRecord, reviewRequirementSatisfied } from './review.mjs';
import { createTask, readTask, updateTask, listTasks } from './state-manager.mjs';
import { createHandoff } from './handoff.mjs';

function acceptanceItems(value) {
  const values = Array.isArray(value) ? value : [value].filter(Boolean);
  const items = values.flatMap((item) => String(item).split(/[;；\n]/u))
    .map((item) => item.trim()).filter(Boolean);
  return (items.length ? items : ['完成用户目标并提供可信证据']).map((description, index) => ({
    id: `A${index + 1}`,
    description,
    requiredCovers: [],
    status: 'open'
  }));
}

function loadJsonFile(file) {
  if (!file) return [];
  const absolute = path.resolve(file);
  const value = JSON.parse(fs.readFileSync(absolute, 'utf8'));
  return Array.isArray(value) ? value : [value];
}

function stableFailureFingerprint(changeFingerprint, planFingerprint, inputCycle) {
  return crypto.createHash('sha256').update(JSON.stringify({ changeFingerprint, planFingerprint, inputCycle })).digest('hex');
}

function scopeAndDiffEvidence(task, changeSet, inputCycle) {
  const acceptanceIds = task.acceptance.map((item) => item.id);
  return createEvidence({
    kind: 'tool',
    taskId: task.taskId,
    changeFingerprint: changeSet.fingerprint,
    inputCycle,
    acceptanceIds,
    covers: ['scope', 'diff'],
    source: { type: 'artifact', actor: 'ai-system', session: null },
    result: { status: 'passed', summary: `${changeSet.files.length} 个任务改动文件位于授权 Scope` },
    createdAt: changeSet.computedAt
  });
}

function evidenceFromCheck(task, changeSet, inputCycle, check) {
  return createEvidence({
    kind: 'tool',
    taskId: task.taskId,
    changeFingerprint: changeSet.fingerprint,
    inputCycle,
    acceptanceIds: task.acceptance.map((item) => item.id),
    covers: check.covers ?? [],
    source: {
      type: 'command',
      actor: 'ai-system',
      session: null,
      command: check.name,
      cwd: changeSet.gitRoot
    },
    result: {
      status: check.status === 0 && !check.error ? 'passed' : 'failed',
      exitCode: check.status,
      durationMs: check.durationMs,
      summary: check.error ?? check.stderr?.text ?? null
    },
    cache: {
      cacheable: check.cacheable === true,
      cacheKey: check.cacheKey ?? null,
      reused: check.reused === true,
      reusedFrom: null
    }
  });
}

export function prepareTask(options = {}) {
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const intent = String(options.intent ?? '').trim();
  if (!intent) throw new Error('准备任务必须提供 Intent');
  const acceptance = acceptanceItems(options.acceptance);
  const classification = classifyTask({
    intent,
    acceptance: acceptance.map((item) => item.description).join(' '),
    tracked: options.tracked !== false,
    handoffRequired: options.handoffRequired === true
  });
  const built = buildContext({
    cwd,
    projectId: options.projectId,
    intent,
    acceptance: acceptance.map((item) => item.description).join(' '),
    classification,
    skills: options.skills ?? []
  });
  const gitRoot = built.context.gitRoot;
  if (!gitRoot) throw new Error('写任务必须位于可确认的 Git 工作树');
  const scope = normalizeScope(built.executionTarget.targetPath, options.scope ?? '.', gitRoot);
  const baseline = captureBaseline(gitRoot);
  const budget = createBudget({
    mode: classification.controlMode,
    limitMs: options.budgetMs
  });
  return createTask({
    stateRoot: options.stateRoot,
    goal: { summary: intent, nonGoals: options.nonGoals ?? [], assumptions: [], openQuestions: [] },
    acceptance,
    authorization: {
      scope: [scope],
      externalActions: [],
      explicitReviewRequirement: options.explicitReviewRequirement ?? null
    },
    classification,
    context: built,
    baseline,
    verification: {
      budget,
      inputCycle: 0,
      lastFailureFingerprint: null,
      diagnosticRetryUsed: false,
      missingCovers: [],
      stopReason: null
    }
  });
}

export function deliverTask(options = {}) {
  const current = readTask({ stateRoot: options.stateRoot, taskId: options.taskId });
  const task = current.task;
  const scope = task.authorization.scope[0];
  const beforeChecks = computeChangeSet(task.baseline);
  assertChangeSetWithinScope(beforeChecks, scope);
  const isolation = userChangesRemainIsolated(task.baseline, beforeChecks);
  const classification = reclassifyFromChangeSet(task.classification, beforeChecks);

  let inputCycle = Number(task.verification?.inputCycle ?? 0);
  const inputChanged = Boolean(options.inputChange);
  if (inputChanged) {
    if (!options.inputChangeReason) throw new Error('声明验证输入变化时必须说明原因');
    inputCycle += 1;
  }

  let evidence = [
    ...(task.evidence ?? []).filter((item) => (
      item.subject?.changeFingerprint === beforeChecks.fingerprint
      && Number(item.subject?.inputCycle ?? -1) === inputCycle
    )),
    ...loadJsonFile(options.evidenceFile),
    scopeAndDiffEvidence(task, beforeChecks, inputCycle)
  ];
  let reviews = [...(task.reviews ?? []), ...loadJsonFile(options.reviewFile)];

  const observableBrowserBehavior = options.observableBrowserBehavior === true;
  let requiredCovers = determineEvidenceRequirements({
    classification,
    changeSet: beforeChecks,
    acceptance: task.acceptance,
    observableBrowserBehavior
  });

  let summary = evidenceSummary({
    acceptance: task.acceptance,
    evidence,
    requiredCovers,
    context: {
      taskId: task.taskId,
      changeFingerprint: beforeChecks.fingerprint,
      inputCycle,
      changeComputedAt: beforeChecks.computedAt,
      gitRoot: beforeChecks.gitRoot
    }
  });

  let checkExecution = null;
  let changeSet = beforeChecks;
  let lastFailureFingerprint = inputChanged ? null : task.verification?.lastFailureFingerprint ?? null;
  let diagnosticRetryUsed = inputChanged ? false : task.verification?.diagnosticRetryUsed === true;

  if (options.autoChecks !== false && summary.missingCovers.length > 0) {
    const checks = loadChecks(changeSet.gitRoot, {
      templateRoot: task.context?.context?.template?.path ?? null
    });
    const plan = planChecks({
      cwd: changeSet.gitRoot,
      profile: classification.controlMode,
      requiredCovers: summary.missingCovers,
      existingCovers: summary.covers,
      checks
    });
    const failureFingerprint = stableFailureFingerprint(changeSet.fingerprint, plan.fingerprint, inputCycle);
    const rerun = canRerunVerification({
      previousFailure: lastFailureFingerprint === failureFingerprint,
      inputChanged,
      diagnosticRetry: options.diagnosticRetry === true,
      diagnosticRetryUsed
    });
    if (!rerun.allowed) throw new Error(rerun.reason === 'diagnostic-retry-already-used'
      ? '相同输入已经使用过一次诊断性重试'
      : '验证输入没有变化，禁止机械重复失败检查');

    checkExecution = executeCheckPlan(plan, {
      cwd: changeSet.gitRoot,
      stateRoot: current.stateRoot,
      cacheFile: current.cacheFile,
      budget: task.verification.budget,
      changeFingerprint: changeSet.fingerprint,
      inputCycle,
      environmentIdentity: options.environmentIdentity ?? null
    });

    const afterChecks = computeChangeSet(task.baseline);
    if (afterChecks.fingerprint !== beforeChecks.fingerprint) {
      changeSet = afterChecks;
      checkExecution = {
        ...checkExecution,
        ok: false,
        status: 'unavailable',
        stopReason: 'check-mutated-input',
        failure: '自动检查改变了任务输入，原 Evidence 已失效'
      };
      evidence = [];
    } else if (options.diagnosticRetry === true && checkExecution.status === 'passed') {
      checkExecution = {
        ...checkExecution,
        ok: false,
        status: 'unavailable',
        stopReason: 'diagnostic-only',
        failure: '诊断性重试通过不能直接成为稳定 Evidence'
      };
      diagnosticRetryUsed = true;
      lastFailureFingerprint = failureFingerprint;
    } else {
      evidence.push(...checkExecution.results
        .filter((item) => item.status === 0 && !item.error)
        .map((item) => evidenceFromCheck(task, changeSet, inputCycle, item)));
      if (!checkExecution.ok) {
        lastFailureFingerprint = failureFingerprint;
        if (options.diagnosticRetry === true) diagnosticRetryUsed = true;
      } else {
        lastFailureFingerprint = null;
      }
    }
  }

  summary = evidenceSummary({
    acceptance: task.acceptance,
    evidence,
    requiredCovers,
    context: {
      taskId: task.taskId,
      changeFingerprint: changeSet.fingerprint,
      inputCycle,
      changeComputedAt: changeSet.computedAt,
      gitRoot: changeSet.gitRoot
    }
  });

  const reviewPackage = task.reviewPackage?.changeFingerprint === changeSet.fingerprint
    ? task.reviewPackage
    : buildReviewPackage({
      taskId: task.taskId,
      changeFingerprint: changeSet.fingerprint,
      goal: task.goal,
      acceptance: task.acceptance,
      evidenceSummary: {
        coveredAcceptance: summary.coveredAcceptance,
        covers: summary.covers,
        missingAcceptance: summary.missingAcceptance,
        missingCovers: summary.missingCovers
      },
      residualRisks: options.residualRisks ?? []
    });
  const validReviews = reviews.filter((record) => validateReviewRecord(record, {
    taskId: task.taskId,
    changeFingerprint: changeSet.fingerprint,
    packageFingerprint: reviewPackage.packageFingerprint,
    packageCreatedAt: reviewPackage.createdAt
  }).valid);
  const reviewSatisfied = reviewRequirementSatisfied(
    task.authorization.explicitReviewRequirement,
    validReviews,
    {
      taskId: task.taskId,
      changeFingerprint: changeSet.fingerprint,
      packageFingerprint: reviewPackage.packageFingerprint,
      packageCreatedAt: reviewPackage.createdAt
    }
  );

  let decision;
  if (checkExecution?.stopReason === 'budget') {
    decision = { decision: 'saved', reasons: ['budget'] };
  } else if (checkExecution && !checkExecution.ok) {
    decision = { decision: 'needs_rework', reasons: [checkExecution.stopReason ?? checkExecution.status] };
  } else {
    decision = evaluateDeliveryEligibility({
      identityValid: true,
      scopeValid: true,
      userChangesIsolated: isolation.ok,
      blockers: task.blockers,
      invalidEvidence: summary.invalid,
      missingAcceptance: summary.missingAcceptance,
      missingCovers: summary.missingCovers,
      explicitReviewRequirement: task.authorization.explicitReviewRequirement,
      reviewSatisfied
    });
  }

  const status = decision.decision;
  return updateTask({
    stateRoot: options.stateRoot,
    taskId: task.taskId,
    expectedRevision: task.stateRevision,
    mutate(next) {
      next.status = status;
      next.classification = classification;
      next.changeSet = changeSet;
      next.evidence = evidence;
      next.reviews = validReviews;
      next.residualRisks = options.residualRisks ?? next.residualRisks;
      next.verification = {
        ...next.verification,
        budget: checkExecution?.budget ?? next.verification.budget,
        inputCycle,
        lastFailureFingerprint,
        diagnosticRetryUsed,
        missingCovers: summary.missingCovers,
        stopReason: checkExecution?.stopReason ?? null,
        lastInputChange: inputChanged ? { type: options.inputChange, reason: options.inputChangeReason } : null
      };
      next.reviewPackage = reviewPackage;
      next.deliveryDecision = decision;
      return next;
    }
  });
}

export function acceptTask(options = {}) {
  const current = readTask({ stateRoot: options.stateRoot, taskId: options.taskId });
  const task = current.task;
  const decision = options.decision === '通过' ? 'passed' : options.decision === '退回' ? 'rejected' : options.decision;
  if (!['passed', 'rejected'].includes(decision)) throw new Error('验收决定只能是通过或退回');
  if (decision === 'rejected') {
    return updateTask({
      stateRoot: options.stateRoot, taskId: task.taskId, expectedRevision: task.stateRevision,
      mutate(next) {
        next.status = 'needs_rework';
        next.userAcceptance = { decision: 'rejected', note: options.note ?? null, decidedAt: new Date().toISOString() };
        return next;
      }
    });
  }
  if (task.status !== 'waiting_acceptance') throw new Error(`任务当前不能验收通过: ${task.status}`);
  const currentChange = computeChangeSet(task.baseline);
  if (currentChange.fingerprint !== task.changeSet?.fingerprint) throw new Error('交付后的目标文件已经变化，必须重新验证和交付');
  return updateTask({
    stateRoot: options.stateRoot, taskId: task.taskId, expectedRevision: task.stateRevision,
    mutate(next) {
      next.status = 'accepted';
      next.userAcceptance = { decision: 'passed', note: options.note ?? null, decidedAt: new Date().toISOString() };
      return next;
    }
  });
}

export function saveTask(options = {}) {
  const current = readTask({ stateRoot: options.stateRoot, taskId: options.taskId });
  return updateTask({
    stateRoot: options.stateRoot, taskId: current.task.taskId, expectedRevision: current.task.stateRevision,
    mutate(next) {
      next.status = 'saved';
      next.handoff = createHandoff(next);
      return next;
    }
  });
}

export function cancelTask(options = {}) {
  const current = readTask({ stateRoot: options.stateRoot, taskId: options.taskId });
  return updateTask({
    stateRoot: options.stateRoot, taskId: current.task.taskId, expectedRevision: current.task.stateRevision,
    mutate(next) {
      next.status = 'cancelled';
      next.cancelReason = options.note ?? '用户取消';
      return next;
    }
  });
}

export { readTask, listTasks };
