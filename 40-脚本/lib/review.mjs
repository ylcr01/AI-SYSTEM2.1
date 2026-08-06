import crypto from 'node:crypto';
import { payloadHash } from './evidence.mjs';

export function buildReviewPackage(input = {}) {
  const pack = {
    schemaVersion: 3,
    id: input.id ?? `review-package-${crypto.randomUUID()}`,
    taskId: input.taskId,
    changeFingerprint: input.changeFingerprint,
    goal: input.goal,
    acceptance: input.acceptance ?? [],
    evidenceSummary: input.evidenceSummary ?? {},
    residualRisks: input.residualRisks ?? [],
    createdAt: input.createdAt ?? new Date().toISOString()
  };
  pack.packageFingerprint = payloadHash(pack);
  return pack;
}

export function createReviewRecord(input = {}) {
  const record = {
    schemaVersion: 3,
    id: input.id ?? `review-${crypto.randomUUID()}`,
    kind: input.kind ?? 'self',
    subject: {
      taskId: input.taskId,
      changeFingerprint: input.changeFingerprint,
      packageFingerprint: input.packageFingerprint
    },
    implementer: input.implementer ?? null,
    reviewer: input.reviewer,
    decision: input.decision ?? 'advisory',
    findings: input.findings ?? [],
    createdAt: input.createdAt ?? new Date().toISOString()
  };
  record.payloadHash = payloadHash(record);
  return record;
}

export function validateReviewRecord(record, context = {}) {
  const errors = [];
  if (record?.schemaVersion !== 3) errors.push('Review Schema 必须是 3');
  if (record?.payloadHash !== payloadHash(record)) errors.push('Review Payload Hash 无效');
  if (record?.subject?.taskId !== context.taskId) errors.push('Review 不属于当前 Task');
  if (record?.subject?.changeFingerprint !== context.changeFingerprint) errors.push('Review 不属于当前 ChangeSet');
  if (context.packageFingerprint && record?.subject?.packageFingerprint !== context.packageFingerprint) errors.push('Review Package 已过期');
  if (context.packageCreatedAt && Date.parse(record?.createdAt ?? 0) < Date.parse(context.packageCreatedAt)) errors.push('Review 早于 Review Package');

  if (record?.kind === 'independent-agent') {
    if (!record.reviewer?.actor || !record.reviewer?.session || !record.reviewer?.provenance) {
      errors.push('Independent Review 缺少 Actor、Session 或 Provenance');
    }
    if (record.implementer?.actor === record.reviewer?.actor) errors.push('Independent Reviewer 与 Implementer Actor 相同');
    if (record.implementer?.session === record.reviewer?.session) errors.push('Independent Reviewer 与 Implementer Session 相同');
  }
  return { valid: errors.length === 0, errors };
}

export function reviewRequirementSatisfied(requirement, records = [], context = {}) {
  if (!requirement) return true;
  return records.some((record) => {
    const validation = validateReviewRecord(record, context);
    if (!validation.valid || !['passed', 'advisory'].includes(record.decision)) return false;
    return requirement.kind ? record.kind === requirement.kind : true;
  });
}
