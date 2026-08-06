import crypto from 'node:crypto';

function hash(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function createHandoff(task) {
  const handoff = {
    schemaVersion: 2,
    taskId: task.taskId,
    stateRevision: task.stateRevision,
    goal: task.goal,
    acceptance: task.acceptance,
    authorization: task.authorization,
    classification: task.classification,
    context: task.context,
    baselineFingerprint: task.baseline?.fingerprint ?? null,
    changeFingerprint: task.changeSet?.fingerprint ?? null,
    evidenceIds: (task.evidence ?? []).map((item) => item.id),
    blockers: task.blockers ?? [],
    residualRisks: task.residualRisks ?? [],
    next: task.status,
    createdAt: new Date().toISOString()
  };
  handoff.fingerprint = hash(handoff);
  return handoff;
}

export function handoffIsFresh(handoff, task) {
  if (!handoff || !task) return false;
  const expected = { ...handoff };
  delete expected.fingerprint;
  return handoff.fingerprint === hash(expected)
    && handoff.taskId === task.taskId
    && handoff.changeFingerprint === (task.changeSet?.fingerprint ?? null);
}
