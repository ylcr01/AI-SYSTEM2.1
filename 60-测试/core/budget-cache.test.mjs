import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createBudget, consumeBudget, budgetDecision } from '../../40-脚本/lib/verification-budget.mjs';
import { cacheEligible, checkCacheKey, saveCheckCache, lookupCheckCache } from '../../40-脚本/lib/check-cache.mjs';
import { tempDir } from '../helpers.mjs';

test('预算针对整个验证周期累计', () => {
  let budget = createBudget({ mode: 'standard', limitMs: 100 });
  budget = consumeBudget(budget, 60);
  assert.equal(budgetDecision(budget).remainingMs, 40);
  budget = consumeBudget(budget, 40);
  assert.equal(budgetDecision(budget).allowed, false);
});

test('只有无副作用检查可缓存', () => {
  assert.equal(cacheEligible({ cacheable: true, sideEffect: 'none' }), true);
  assert.equal(cacheEligible({ cacheable: true, sideEffect: 'workspace' }), false);
});

test('缓存绑定 ChangeSet、周期、命令和环境', (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'cache.json');
  const key = checkCacheKey({
    changeFingerprint: 'c1', inputCycle: 0,
    command: 'node', args: ['-e', '0'], cwd: dir, environmentIdentity: 'local'
  });
  saveCheckCache(file, key, { status: 0, error: null });
  assert.equal(lookupCheckCache(file, key).status, 0);
  const changed = checkCacheKey({
    changeFingerprint: 'c1', inputCycle: 1,
    command: 'node', args: ['-e', '0'], cwd: dir, environmentIdentity: 'local'
  });
  assert.equal(lookupCheckCache(file, changed), null);
});
