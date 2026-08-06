import assert from 'node:assert/strict';
import test from 'node:test';
import { buildContext } from '../../40-脚本/lib/context-builder.mjs';
import { gitRepo } from '../helpers.mjs';

test('局部任务不加载 Canonical', (t) => {
  const repo = gitRepo(t);
  const result = buildContext({ cwd: repo, intent: '修复 Web 页面局部 Bug', acceptance: '行为正确' });
  assert.equal(result.classification.structureImpact, 'local');
  assert.equal(result.quality.exemplars.length, 0);
});

test('结构性任务最多加载一个主要 Canonical', (t) => {
  const repo = gitRepo(t);
  const result = buildContext({ cwd: repo, intent: '新增 Web 模块并调整架构职责', acceptance: '模块职责清楚' });
  assert.equal(result.classification.structureImpact, 'structural');
  assert.ok(result.quality.contracts.length >= 1);
  assert.ok(result.quality.exemplars.length <= 1);
});

test('额外 Agent 不在上下文中被自动要求', (t) => {
  const repo = gitRepo(t);
  const result = buildContext({ cwd: repo, intent: '修改权限实现', acceptance: '权限正确' });
  assert.equal(JSON.stringify(result).includes('verifierRequirement'), false);
  assert.match(result.next.join(' '), /模型自行决定/);
});
