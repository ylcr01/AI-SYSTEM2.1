import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  captureBaseline, computeChangeSet, normalizeScope, assertChangeSetWithinScope
} from '../../40-脚本/lib/git-state.mjs';
import { gitRepo } from '../helpers.mjs';

test('Baseline 后只计算任务新增变化', (t) => {
  const repo = gitRepo(t);
  const baseline = captureBaseline(repo);
  fs.writeFileSync(path.join(repo, 'target.txt'), 'changed\n');
  const changeSet = computeChangeSet(baseline);
  assert.deepEqual(changeSet.files.map((item) => item.path), ['target.txt']);
  assert.equal(typeof changeSet.fingerprint, 'string');
});

test('Scope 相对执行目标解析且越界被拒绝', (t) => {
  const repo = gitRepo(t);
  fs.mkdirSync(path.join(repo, 'allowed'));
  const baseline = captureBaseline(repo);
  const scope = normalizeScope(repo, 'allowed', repo);
  fs.writeFileSync(path.join(repo, 'outside.txt'), 'x\n');
  const changeSet = computeChangeSet(baseline);
  assert.throws(() => assertChangeSetWithinScope(changeSet, scope), /越出授权范围/);
  assert.throws(() => normalizeScope(repo, '../outside', repo), /必须位于/);
});
