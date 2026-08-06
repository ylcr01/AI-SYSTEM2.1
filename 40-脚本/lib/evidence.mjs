import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  }
  return value;
}

export function payloadHash(value) {
  const copy = structuredClone(value);
  delete copy.payloadHash;
  return crypto.createHash('sha256').update(JSON.stringify(canonical(copy))).digest('hex');
}

export function createEvidence(input = {}) {
  const evidence = {
    schemaVersion: 3,
    id: input.id ?? `evidence-${crypto.randomUUID()}`,
    kind: input.kind ?? 'tool',
    subject: {
      taskId: input.taskId,
      changeFingerprint: input.changeFingerprint,
      inputCycle: Number(input.inputCycle ?? 0)
    },
    acceptanceIds: [...new Set(input.acceptanceIds ?? [])],
    covers: [...new Set(input.covers ?? [])],
    source: input.source ?? { type: 'command' },
    result: input.result ?? { status: 'passed' },
    cache: input.cache ?? null,
    createdAt: input.createdAt ?? new Date().toISOString()
  };
  evidence.payloadHash = payloadHash(evidence);
  return evidence;
}

const HUMAN_FORBIDDEN_COVERS = new Set([
  'typecheck', 'unit', 'integration', 'package', 'data', 'rollback', 'browser-runtime'
]);

export function validateEvidence(evidence, context = {}) {
  const errors = [];
  if (evidence?.schemaVersion !== 3) errors.push('Evidence Schema 必须是 3');
  if (!evidence?.id || !evidence?.kind) errors.push('Evidence 缺少 ID 或 Kind');
  if (evidence?.payloadHash !== payloadHash(evidence)) errors.push('Evidence Payload Hash 无效');
  if (evidence?.subject?.taskId !== context.taskId) errors.push('Evidence 不属于当前 Task');
  if (evidence?.subject?.changeFingerprint !== context.changeFingerprint) errors.push('Evidence 不属于当前 ChangeSet');
  if (Number(evidence?.subject?.inputCycle ?? -1) !== Number(context.inputCycle ?? 0)) errors.push('Evidence 输入周期无效');
  if (!Array.isArray(evidence?.acceptanceIds) || evidence.acceptanceIds.length === 0) errors.push('Evidence 未绑定 Acceptance');
  if (!Array.isArray(evidence?.covers) || evidence.covers.length === 0) errors.push('Evidence 未声明 Covers');
  if (['self', 'user'].includes(evidence?.kind)) {
    for (const cover of evidence.covers ?? []) {
      if (HUMAN_FORBIDDEN_COVERS.has(cover)) errors.push(`人工 Evidence 不能声明 ${cover}`);
    }
  }
  if (evidence?.source?.artifact) {
    const artifact = path.resolve(context.gitRoot ?? process.cwd(), evidence.source.artifact);
    if (!fs.existsSync(artifact)) errors.push(`Evidence Artifact 不存在: ${evidence.source.artifact}`);
  }
  // ChangeSet Fingerprint 是新鲜度的权威。相同内容被重新计算时，
  // computedAt 会变化，但不能因此让同一 ChangeSet 的 Evidence 失效。
  return { valid: errors.length === 0, errors };
}

export function validateEvidenceSet(evidenceList = [], context = {}) {
  const valid = [];
  const invalid = [];
  for (const evidence of evidenceList) {
    const result = validateEvidence(evidence, context);
    (result.valid ? valid : invalid).push(result.valid ? evidence : { evidence, errors: result.errors });
  }
  const coveredAcceptance = new Set();
  const covers = new Set();
  for (const evidence of valid) {
    if (!['passed', 'accepted'].includes(evidence.result?.status)) continue;
    for (const id of evidence.acceptanceIds ?? []) coveredAcceptance.add(id);
    for (const cover of evidence.covers ?? []) covers.add(cover);
  }
  return { valid, invalid, coveredAcceptance: [...coveredAcceptance], covers: [...covers] };
}

export function evidenceSummary(input = {}) {
  const acceptanceIds = (input.acceptance ?? []).map((item) => item.id);
  const validSet = validateEvidenceSet(input.evidence ?? [], input.context ?? {});
  return {
    ...validSet,
    missingAcceptance: acceptanceIds.filter((id) => !validSet.coveredAcceptance.includes(id)),
    missingCovers: (input.requiredCovers ?? []).filter((cover) => !validSet.covers.includes(cover))
  };
}
