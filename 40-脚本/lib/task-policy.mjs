const HARD_RISK_PATTERNS = [
  ['security', /(^|\/)(auth|authentication|authorization|security|permissions?|privacy)(\/|$)/iu],
  ['database-migration', /(^|\/)(migrations?|database|schema)(\/|$)/iu],
  ['production', /(^|\/)(production|deploy|deployment|infra|infrastructure)(\/|$)/iu],
  ['workflow', /(^|\/)\.github\/workflows\//iu],
  ['build-contract', /(^|\/)(Dockerfile|docker-compose(?:\.[^.]+)?\.ya?ml|package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|pom\.xml|build\.gradle|Cargo\.toml|go\.mod|tsconfig\.json|vite\.config\.[^/]+|webpack\.config\.[^/]+|next\.config\.[^/]+)$/iu],
  ['public-contract', /(^|\/)(api|contracts?|public)(\/|$)/iu]
];

const STRUCTURAL_WORDS = /架构|新模块|模块拆分|职责|公共接口|数据模型|跨仓|重构体系|architecture|new module|public contract/iu;
const QUICK_WORDS = /文档|注释|错字|文案|README|静态配置|说明|comment|typo|docs?/iu;
const CONTROLLED_WORDS = /权限|安全|隐私|迁移|生产|发布|部署|不可逆|外部写入|authorization|security|migration|production|deploy|release/iu;

export function classifyTask(input = {}) {
  const text = [input.intent, input.acceptance].filter(Boolean).join(' ');
  let controlMode = CONTROLLED_WORDS.test(text) ? 'controlled' : QUICK_WORDS.test(text) ? 'quick' : 'standard';
  const structureImpact = STRUCTURAL_WORDS.test(text) ? 'structural' : controlMode === 'quick' ? 'none' : 'local';
  const continuity = input.handoffRequired ? 'handoff-required' : input.tracked === false ? 'ephemeral' : 'tracked';
  return {
    controlMode,
    structureImpact,
    continuity,
    reasons: controlMode === 'controlled' ? ['intent-risk-signal'] : []
  };
}

export function reclassifyFromChangeSet(classification, changeSet) {
  const reasons = [];
  for (const file of changeSet?.files ?? []) {
    for (const [reason, pattern] of HARD_RISK_PATTERNS) {
      if (pattern.test(file.path)) reasons.push(`${reason}:${file.path}`);
    }
  }
  const unique = [...new Set(reasons)];
  if (unique.length === 0) return { ...classification, reclassificationReasons: [] };
  return {
    ...classification,
    controlMode: 'controlled',
    reclassificationReasons: unique
  };
}

export function determineEvidenceRequirements(input = {}) {
  const mode = input.classification?.controlMode ?? 'standard';
  const changedPaths = (input.changeSet?.files ?? []).map((item) => item.path);
  const covers = new Set(['scope', 'diff']);
  const acceptance = input.acceptance ?? [];
  for (const item of acceptance) for (const cover of item.requiredCovers ?? []) covers.add(cover);

  if (mode !== 'quick') covers.add('behavior');
  if (mode === 'controlled') covers.add('negative-path');

  const joined = changedPaths.join(' ');
  if (/\.(ts|tsx|vue)$/iu.test(joined)) covers.add('typecheck');
  if (/(migrations?|database|schema)/iu.test(joined)) {
    covers.add('data');
    covers.add('rollback');
  }
  if (/package\.json|lock\.yaml|lock\.json|Dockerfile|vite\.config|webpack\.config|tsconfig/iu.test(joined)) covers.add('package');
  if (input.observableBrowserBehavior === true) covers.add('browser');
  if (input.structureImpact === 'structural' || input.classification?.structureImpact === 'structural') covers.add('architecture');

  return [...covers];
}

export function shouldStopVerification(input = {}) {
  const missingAcceptance = input.missingAcceptance ?? [];
  const missingCovers = input.missingCovers ?? [];
  const blockers = input.blockers ?? [];
  const invalidEvidence = input.invalidEvidence ?? [];
  if (blockers.length) return { stop: true, decision: 'blocked', reason: 'blocker' };
  if (invalidEvidence.length) return { stop: false, decision: 'verifying', reason: 'invalid-evidence' };
  if (missingAcceptance.length || missingCovers.length) return { stop: false, decision: 'verifying', reason: 'missing-evidence' };
  return { stop: true, decision: 'sufficient', reason: 'evidence-sufficient' };
}

export function evaluateDeliveryEligibility(input = {}) {
  if (!input.identityValid) return { decision: 'blocked', reasons: ['identity'] };
  if (!input.scopeValid) return { decision: 'blocked', reasons: ['scope'] };
  if (!input.userChangesIsolated) return { decision: 'blocked', reasons: ['user-changes'] };
  if ((input.blockers ?? []).length) return { decision: 'blocked', reasons: ['blockers'] };
  if ((input.invalidEvidence ?? []).length) return { decision: 'verifying', reasons: ['invalid-evidence'] };
  if ((input.missingAcceptance ?? []).length || (input.missingCovers ?? []).length) {
    return { decision: 'verifying', reasons: ['missing-evidence'] };
  }

  // Review is only a gate when the user or project explicitly requires it.
  const requirement = input.explicitReviewRequirement ?? null;
  if (requirement && !input.reviewSatisfied) return { decision: 'reviewing', reasons: ['explicit-review-requirement'] };
  return { decision: 'waiting_acceptance', reasons: [] };
}

export function evaluateExternalAction(input = {}) {
  const authorization = input.authorization;
  if (!authorization?.approvedByUser) return { decision: 'block', reason: 'missing-user-authorization' };
  if (authorization.action !== input.action || authorization.target !== input.target) {
    return { decision: 'block', reason: 'authorization-target-mismatch' };
  }
  if (!authorization.rollback && input.highRisk) return { decision: 'block', reason: 'missing-rollback' };
  return { decision: 'allow' };
}

export function canRerunVerification(input = {}) {
  if (!input.previousFailure) return { allowed: true, reason: 'no-previous-failure' };
  if (input.inputChanged) return { allowed: true, reason: 'input-changed' };
  if (input.diagnosticRetry && !input.diagnosticRetryUsed) return { allowed: true, reason: 'diagnostic-retry' };
  return { allowed: false, reason: input.diagnosticRetryUsed ? 'diagnostic-retry-already-used' : 'same-input-failure' };
}
