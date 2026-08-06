import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { prepareTask, deliverTask } from '../../40-脚本/lib/task-runner.mjs';
import { createReviewRecord } from '../../40-脚本/lib/review.mjs';
import { gitRepo, tempDir } from '../helpers.mjs';

test('只有用户明确要求时 Independent Review 才成为 Gate', (t) => {
  const repo = gitRepo(t);
  const stateRoot = tempDir(t);
  const prepared = prepareTask({
    cwd: repo, stateRoot,
    intent: '修复普通功能',
    acceptance: ['功能正确'],
    scope: '.',
    explicitReviewRequirement: {
      kind: 'independent-agent',
      description: '用户明确要求另一个 Agent 复核'
    }
  });
  fs.writeFileSync(path.join(repo, 'target.txt'), 'changed\n');
  const first = deliverTask({ stateRoot, taskId: prepared.task.taskId });
  assert.equal(first.task.status, 'reviewing');

  const pack = first.task.reviewPackage;
  const review = createReviewRecord({
    kind: 'independent-agent',
    taskId: first.task.taskId,
    changeFingerprint: first.task.changeSet.fingerprint,
    packageFingerprint: pack.packageFingerprint,
    implementer: { actor: 'model-a', session: 'session-a' },
    reviewer: {
      actor: 'model-b',
      session: 'session-b',
      provenance: { provider: 'test', requestId: 'r1' }
    },
    decision: 'passed',
    createdAt: new Date(Date.parse(pack.createdAt) + 1000).toISOString()
  });
  const reviewFile = path.join(stateRoot, 'review.json');
  fs.writeFileSync(reviewFile, JSON.stringify(review, null, 2));
  const second = deliverTask({
    stateRoot,
    taskId: prepared.task.taskId,
    reviewFile
  });
  assert.equal(second.task.status, 'waiting_acceptance');
});
