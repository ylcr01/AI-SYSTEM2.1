import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { prepareTask, deliverTask, acceptTask, readTask } from '../../40-脚本/lib/task-runner.mjs';
import { gitRepo, tempDir } from '../helpers.mjs';

test('Standard 任务完成准备、自动验证、交付和用户验收', (t) => {
  const repo = gitRepo(t);
  const stateRoot = tempDir(t);
  const prepared = prepareTask({
    cwd: repo, stateRoot,
    intent: '修复普通功能',
    acceptance: ['功能正确'],
    scope: '.'
  });
  fs.writeFileSync(path.join(repo, 'target.txt'), 'changed\n');
  const delivered = deliverTask({ stateRoot, taskId: prepared.task.taskId });
  assert.equal(delivered.task.status, 'waiting_acceptance');
  assert.ok(delivered.task.evidence.some((item) => item.covers.includes('behavior')));
  const accepted = acceptTask({
    stateRoot, taskId: prepared.task.taskId, decision: '通过'
  });
  assert.equal(accepted.task.status, 'accepted');
});

test('Controlled 不自动要求独立 Agent', (t) => {
  const repo = gitRepo(t);
  const stateRoot = tempDir(t);
  const prepared = prepareTask({
    cwd: repo, stateRoot,
    intent: '修改权限实现',
    acceptance: ['授权用户成功', '无权限用户拒绝'],
    scope: '.'
  });
  fs.mkdirSync(path.join(repo, 'auth'));
  fs.writeFileSync(path.join(repo, 'auth', 'permission.js'), 'export const ok = true;\n');
  const delivered = deliverTask({ stateRoot, taskId: prepared.task.taskId });
  assert.equal(delivered.task.classification.controlMode, 'controlled');
  assert.equal(delivered.task.authorization.explicitReviewRequirement, null);
  assert.notEqual(delivered.task.status, 'reviewing');
  assert.equal(delivered.task.status, 'waiting_acceptance');
});

test('交付后文件变化使用户验收失败', (t) => {
  const repo = gitRepo(t);
  const stateRoot = tempDir(t);
  const prepared = prepareTask({
    cwd: repo, stateRoot, intent: '修复普通功能',
    acceptance: ['功能正确'], scope: '.'
  });
  const file = path.join(repo, 'target.txt');
  fs.writeFileSync(file, 'delivery\n');
  const delivered = deliverTask({ stateRoot, taskId: prepared.task.taskId });
  assert.equal(delivered.task.status, 'waiting_acceptance');
  fs.writeFileSync(file, 'changed after delivery\n');
  assert.throws(() => acceptTask({
    stateRoot, taskId: prepared.task.taskId, decision: '通过'
  }), /必须重新验证/);
});

test('相同输入失败禁止机械重跑，输入变化后可继续', (t) => {
  const repo = gitRepo(t, { checks: [{
    name: 'environment',
    command: process.execPath,
    args: ['-e', "process.exit(process.env.READY === '1' ? 0 : 1)"],
    profiles: ['standard','controlled'],
    covers: ['behavior','negative-path'],
    sideEffect: 'none',
    cacheable: false,
    estimatedCost: 'very-low',
    timeoutMs: 5000
  }]});
  const stateRoot = tempDir(t);
  const prepared = prepareTask({
    cwd: repo, stateRoot, intent: '验证普通服务功能',
    acceptance: ['服务正常'], scope: '.'
  });
  fs.writeFileSync(path.join(repo, 'target.txt'), 'changed\n');
  const old = process.env.READY;
  process.env.READY = '0';
  try {
    const failed = deliverTask({ stateRoot, taskId: prepared.task.taskId });
    assert.equal(failed.task.status, 'needs_rework');
    assert.throws(() => deliverTask({
      stateRoot, taskId: prepared.task.taskId
    }), /禁止机械重复/);
    process.env.READY = '1';
    const passed = deliverTask({
      stateRoot, taskId: prepared.task.taskId,
      inputChange: 'environment',
      inputChangeReason: '测试服务已完成健康检查'
    });
    assert.equal(passed.task.status, 'waiting_acceptance');
    assert.equal(passed.task.verification.inputCycle, 1);
  } finally {
    if (old === undefined) delete process.env.READY;
    else process.env.READY = old;
  }
});
