import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteJson, appendJsonLine } from './atomic-file.mjs';
import { SYSTEM_ROOT } from './registry.mjs';

const ACTIVE_STATUSES = new Set([
  'prepared', 'waiting_decision', 'implementing', 'verifying', 'reviewing',
  'blocked', 'saved', 'needs_rework', 'waiting_acceptance'
]);
const TERMINAL_STATUSES = new Set(['accepted', 'cancelled']);

function statePaths(stateRoot) {
  const root = path.resolve(stateRoot ?? path.join(SYSTEM_ROOT, '80-运行记录'));
  return {
    root,
    active: path.join(root, '进行中'),
    pending: path.join(root, '.pending'),
    history: path.join(root, '历史.jsonl'),
    cache: path.join(root, 'check-cache.json')
  };
}

function taskFile(paths, taskId) {
  if (!/^task-[A-Za-z0-9._-]+$/u.test(taskId ?? '')) throw new Error('任务编号无效');
  return path.join(paths.active, `${taskId}.json`);
}

function createId() {
  return `task-${new Date().toISOString().replace(/[-:.TZ]/gu, '')}-${crypto.randomUUID().slice(0, 8)}`;
}

export function createTask(input = {}) {
  const paths = statePaths(input.stateRoot);
  fs.mkdirSync(paths.active, { recursive: true });
  const now = new Date().toISOString();
  const task = {
    schemaVersion: 5,
    taskId: input.taskId ?? createId(),
    stateRevision: 1,
    status: 'prepared',
    goal: input.goal,
    acceptance: input.acceptance ?? [],
    authorization: input.authorization,
    classification: input.classification,
    context: input.context,
    baseline: input.baseline ?? null,
    changeSet: null,
    evidence: [],
    reviews: [],
    verification: input.verification,
    blockers: [],
    residualRisks: [],
    handoff: null,
    createdAt: now,
    updatedAt: now,
    acceptedAt: null
  };
  atomicWriteJson(taskFile(paths, task.taskId), task, paths.pending);
  return { task, filePath: taskFile(paths, task.taskId), stateRoot: paths.root, cacheFile: paths.cache };
}

export function readTask(input = {}) {
  const paths = statePaths(input.stateRoot);
  const file = taskFile(paths, input.taskId);
  if (!fs.existsSync(file)) throw new Error(`未找到进行中的任务: ${input.taskId}`);
  const task = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (task.schemaVersion !== 5 || TERMINAL_STATUSES.has(task.status)) throw new Error('任务记录无效或已结束');
  return { task, filePath: file, stateRoot: paths.root, cacheFile: paths.cache };
}

export function updateTask(input = {}) {
  const current = readTask(input);
  const task = current.task;
  if (input.expectedRevision !== undefined && Number(input.expectedRevision) !== task.stateRevision) {
    throw new Error(`任务状态版本冲突: 期望 ${input.expectedRevision}，当前 ${task.stateRevision}`);
  }
  const next = typeof input.mutate === 'function'
    ? input.mutate(structuredClone(task))
    : { ...task, ...(input.patch ?? {}) };
  if (!next || next.taskId !== task.taskId) throw new Error('状态更新不能改变 Task ID');
  if (![...ACTIVE_STATUSES, ...TERMINAL_STATUSES].includes(next.status)) throw new Error(`无效状态: ${next.status}`);
  next.schemaVersion = 5;
  next.stateRevision = task.stateRevision + 1;
  next.updatedAt = new Date().toISOString();

  const paths = statePaths(input.stateRoot);
  if (TERMINAL_STATUSES.has(next.status)) {
    if (next.status === 'accepted') next.acceptedAt = next.acceptedAt ?? next.updatedAt;
    appendJsonLine(paths.history, next);
    fs.rmSync(current.filePath, { force: true });
    return { task: next, filePath: null, stateRoot: paths.root, cacheFile: paths.cache };
  }
  atomicWriteJson(current.filePath, next, paths.pending);
  return { task: next, filePath: current.filePath, stateRoot: paths.root, cacheFile: paths.cache };
}

export function listTasks(input = {}) {
  const paths = statePaths(input.stateRoot);
  if (!fs.existsSync(paths.active)) return { tasks: [], stateRoot: paths.root };
  const tasks = fs.readdirSync(paths.active)
    .filter((name) => name.endsWith('.json'))
    .map((name) => JSON.parse(fs.readFileSync(path.join(paths.active, name), 'utf8')))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return { tasks, stateRoot: paths.root };
}

export function readHistory(input = {}) {
  const paths = statePaths(input.stateRoot);
  if (!fs.existsSync(paths.history)) return [];
  return fs.readFileSync(paths.history, 'utf8').split(/\r?\n/u).filter(Boolean).map((line) => JSON.parse(line));
}
