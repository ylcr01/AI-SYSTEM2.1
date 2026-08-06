import assert from 'node:assert/strict';
import test from 'node:test';
import { buildReviewPackage, createReviewRecord, validateReviewRecord } from '../../40-脚本/lib/review.mjs';

test('自检允许存在但不能伪装独立', () => {
  const pack = buildReviewPackage({ taskId: 'task-x', changeFingerprint: 'c1', goal: {}, acceptance: [] });
  const invalid = createReviewRecord({
    kind: 'independent-agent', taskId: 'task-x', changeFingerprint: 'c1',
    packageFingerprint: pack.packageFingerprint,
    implementer: { actor: 'model', session: 's1' },
    reviewer: { actor: 'model', session: 's1', provenance: { tool: 'agent' } },
    decision: 'passed'
  });
  assert.equal(validateReviewRecord(invalid, {
    taskId: 'task-x', changeFingerprint: 'c1',
    packageFingerprint: pack.packageFingerprint, packageCreatedAt: pack.createdAt
  }).valid, false);
});

test('不同 Actor、Session 且有 Provenance 可声明 Independent', () => {
  const pack = buildReviewPackage({ taskId: 'task-x', changeFingerprint: 'c1', goal: {}, acceptance: [] });
  const record = createReviewRecord({
    kind: 'independent-agent', taskId: 'task-x', changeFingerprint: 'c1',
    packageFingerprint: pack.packageFingerprint,
    implementer: { actor: 'model-a', session: 's1' },
    reviewer: { actor: 'model-b', session: 's2', provenance: { provider: 'test' } },
    decision: 'passed',
    createdAt: new Date(Date.parse(pack.createdAt) + 1000).toISOString()
  });
  assert.equal(validateReviewRecord(record, {
    taskId: 'task-x', changeFingerprint: 'c1',
    packageFingerprint: pack.packageFingerprint, packageCreatedAt: pack.createdAt
  }).valid, true);
});
