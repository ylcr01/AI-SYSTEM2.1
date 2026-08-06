import assert from 'node:assert/strict';
import test from 'node:test';
import { createEvidence, validateEvidence, evidenceSummary } from '../../40-脚本/lib/evidence.mjs';

test('Evidence 绑定 Task、ChangeSet、周期和 Payload Hash', () => {
  const evidence = createEvidence({
    taskId: 'task-x', changeFingerprint: 'change-1', inputCycle: 0,
    acceptanceIds: ['A1'], covers: ['behavior'],
    source: { type: 'command' }, result: { status: 'passed' }
  });
  assert.equal(validateEvidence(evidence, {
    taskId: 'task-x', changeFingerprint: 'change-1', inputCycle: 0
  }).valid, true);

  evidence.result.summary = 'tampered';
  assert.equal(validateEvidence(evidence, {
    taskId: 'task-x', changeFingerprint: 'change-1', inputCycle: 0
  }).valid, false);
});

test('人工 Evidence 不能冒充技术检查', () => {
  const evidence = createEvidence({
    kind: 'self', taskId: 'task-x', changeFingerprint: 'change-1', inputCycle: 0,
    acceptanceIds: ['A1'], covers: ['typecheck'],
    source: { type: 'human' }, result: { status: 'passed' }
  });
  assert.match(validateEvidence(evidence, {
    taskId: 'task-x', changeFingerprint: 'change-1', inputCycle: 0
  }).errors.join(' '), /不能声明 typecheck/);
});

test('Evidence Summary 找出缺失 Acceptance 和 Covers', () => {
  const evidence = createEvidence({
    taskId: 'task-x', changeFingerprint: 'change-1', inputCycle: 0,
    acceptanceIds: ['A1'], covers: ['scope'],
    source: { type: 'command' }, result: { status: 'passed' }
  });
  const summary = evidenceSummary({
    acceptance: [{ id: 'A1' }, { id: 'A2' }],
    evidence: [evidence],
    requiredCovers: ['scope', 'behavior'],
    context: { taskId: 'task-x', changeFingerprint: 'change-1', inputCycle: 0 }
  });
  assert.deepEqual(summary.missingAcceptance, ['A2']);
  assert.deepEqual(summary.missingCovers, ['behavior']);
});
