import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { planChecks, executeCheckPlan } from '../../40-脚本/lib/check-planner.mjs';
import { tempDir } from '../helpers.mjs';

test('计划选择最低成本且能补充 Covers 的检查', () => {
  const plan = planChecks({
    profile: 'standard',
    requiredCovers: ['behavior', 'typecheck'],
    checks: [
      { name: 'all', command: 'node', args: [], profiles: ['standard'], covers: ['behavior','typecheck'], sideEffect: 'none', cacheable: true, estimatedCost: 'high' },
      { name: 'behavior', command: 'node', args: [], profiles: ['standard'], covers: ['behavior'], sideEffect: 'none', cacheable: true, estimatedCost: 'low' },
      { name: 'types', command: 'node', args: [], profiles: ['standard'], covers: ['typecheck'], sideEffect: 'none', cacheable: true, estimatedCost: 'low' }
    ]
  });
  assert.deepEqual(plan.checks.map((item) => item.name), ['behavior', 'types']);
  assert.deepEqual(plan.missingCovers, []);
});

test('相同 ChangeSet 的无副作用检查复用缓存', (t) => {
  const dir = tempDir(t);
  const cacheFile = path.join(dir, 'cache.json');
  const check = {
    name: 'ok', command: process.execPath, args: ['-e', 'process.exit(0)'],
    profiles: ['standard'], covers: ['behavior'], sideEffect: 'none',
    cacheable: true, estimatedCost: 'very-low', timeoutMs: 5000
  };
  const plan = { profile: 'standard', checks: [check] };
  const first = executeCheckPlan(plan, {
    cwd: dir, cacheFile, stateRoot: dir,
    budget: { mode: 'standard', limitMs: 10000, spentMs: 0 },
    changeFingerprint: 'c1', inputCycle: 0
  });
  assert.equal(first.ok, true);
  assert.equal(first.results[0].reused, false);
  const second = executeCheckPlan(plan, {
    cwd: dir, cacheFile, stateRoot: dir,
    budget: { mode: 'standard', limitMs: 10000, spentMs: 0 },
    changeFingerprint: 'c1', inputCycle: 0
  });
  assert.equal(second.ok, true);
  assert.equal(second.results[0].reused, true);
  assert.equal(second.results[0].durationMs, 0);
});

test('自动计划禁止外部写入', () => {
  assert.throws(() => executeCheckPlan({
    profile: 'controlled',
    checks: [{ name: 'deploy', command: 'node', args: [], sideEffect: 'external' }]
  }, { cwd: process.cwd(), budget: { mode: 'controlled', limitMs: 1000, spentMs: 0 } }), /禁止执行外部写入/);
});
