import assert from 'node:assert/strict';
import test from 'node:test';
import { createTask, readTask, updateTask, readHistory } from '../../40-脚本/lib/state-manager.mjs';
import { tempDir } from '../helpers.mjs';

test('State Manager 是唯一写入者并使用 Revision', (t) => {
  const stateRoot = tempDir(t);
  const created = createTask({
    stateRoot,
    taskId: 'task-revision',
    goal: { summary: 'x' }, acceptance: [],
    authorization: { scope: [], externalActions: [] },
    classification: { controlMode: 'quick', structureImpact: 'none', continuity: 'tracked' },
    context: {}, baseline: null,
    verification: { budget: { mode: 'quick', limitMs: 1000, spentMs: 0 }, inputCycle: 0 }
  });
  assert.equal(created.task.stateRevision, 1);
  const updated = updateTask({
    stateRoot, taskId: 'task-revision', expectedRevision: 1,
    mutate(task) { task.status = 'saved'; return task; }
  });
  assert.equal(updated.task.stateRevision, 2);
  assert.throws(() => updateTask({
    stateRoot, taskId: 'task-revision', expectedRevision: 1,
    mutate(task) { return task; }
  }), /版本冲突/);
});

test('Accepted 归档到历史并移出进行中', (t) => {
  const stateRoot = tempDir(t);
  createTask({
    stateRoot, taskId: 'task-archive',
    goal: { summary: 'x' }, acceptance: [],
    authorization: { scope: [], externalActions: [] },
    classification: { controlMode: 'quick', structureImpact: 'none', continuity: 'tracked' },
    context: {}, baseline: null,
    verification: { budget: { mode: 'quick', limitMs: 1000, spentMs: 0 }, inputCycle: 0 }
  });
  updateTask({
    stateRoot, taskId: 'task-archive', expectedRevision: 1,
    mutate(task) { task.status = 'accepted'; return task; }
  });
  assert.throws(() => readTask({ stateRoot, taskId: 'task-archive' }), /未找到/);
  assert.equal(readHistory({ stateRoot }).length, 1);
});
