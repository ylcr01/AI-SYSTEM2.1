import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createBudget, budgetDecision, consumeBudget, remainingBudget } from './verification-budget.mjs';
import { cacheEligible, checkCacheKey, lookupCheckCache, saveCheckCache } from './check-cache.mjs';

const COST = { 'very-low': 0, low: 1, medium: 2, high: 3 };

function readJson(file, fallback = null) {
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function validateCheck(check, source) {
  if (!check || typeof check.name !== 'string' || typeof check.command !== 'string' || !Array.isArray(check.args)) {
    throw new Error(`${source} 包含无效检查`);
  }
  const sideEffect = check.sideEffect ?? 'workspace';
  if (!['none', 'workspace', 'external'].includes(sideEffect)) throw new Error(`${check.name} 副作用声明无效`);
  if (check.cacheable === true && sideEffect !== 'none') throw new Error(`${check.name} 只有无副作用检查可以缓存`);
  return {
    profiles: ['standard'],
    covers: ['behavior'],
    estimatedCost: 'medium',
    timeoutMs: 600_000,
    cacheable: false,
    ...check,
    sideEffect,
    source
  };
}

function packageChecks(root, fallback) {
  if (!fallback || fallback.mode === 'none') return [];
  const packageJson = readJson(path.join(root, 'package.json'));
  if (!packageJson?.scripts) return [];
  const requested = fallback.mode === 'selected'
    ? fallback.scripts ?? []
    : ['typecheck', 'lint', 'test', 'build'];
  return requested.filter((name) => packageJson.scripts[name]).map((name) => validateCheck({
    name: `package-${name}`,
    command: 'npm',
    args: ['run', name],
    profiles: name === 'build' ? ['controlled', 'release'] : ['standard', 'controlled', 'release'],
    covers: name === 'typecheck' ? ['typecheck'] : name === 'lint' ? ['static'] : name === 'build' ? ['package'] : ['unit', 'behavior'],
    sideEffect: 'workspace',
    cacheable: false,
    estimatedCost: name === 'build' ? 'high' : 'medium'
  }, 'package.json'));
}

export function loadChecks(cwd, options = {}) {
  const project = readJson(path.join(cwd, '.ai', 'checks.json'), { schemaVersion: 3, packageFallback: { mode: 'auto' }, checks: [] });
  const template = options.templateRoot
    ? readJson(path.join(options.templateRoot, '.ai', 'checks.json'), { checks: [] })
    : { checks: [] };
  const declared = [
    ...(template?.checks ?? []).map((item) => validateCheck(item, 'template')),
    ...(project?.checks ?? []).map((item) => validateCheck(item, 'project'))
  ];
  const names = new Set(declared.map((item) => item.name));
  return [
    ...packageChecks(cwd, project?.packageFallback).filter((item) => !names.has(item.name)),
    ...declared
  ];
}

export function planChecks(input = {}) {
  const required = new Set(input.requiredCovers ?? []);
  const existing = new Set(input.existingCovers ?? []);
  const profile = input.profile ?? 'standard';
  const candidates = (input.checks ?? loadChecks(input.cwd, input))
    .filter((check) => (check.profiles ?? []).includes(profile))
    .filter((check) => check.sideEffect !== 'external')
    .sort((a, b) => (COST[a.estimatedCost] ?? 2) - (COST[b.estimatedCost] ?? 2));

  const selected = [];
  const covered = new Set(existing);
  for (const check of candidates) {
    const contribution = (check.covers ?? []).filter((cover) => required.has(cover) && !covered.has(cover));
    if (contribution.length === 0) continue;
    selected.push(check);
    for (const cover of check.covers ?? []) covered.add(cover);
  }
  const missing = [...required].filter((cover) => !covered.has(cover));
  const fingerprint = crypto.createHash('sha256').update(JSON.stringify(selected.map((check) => ({
    name: check.name, command: check.command, args: check.args, covers: check.covers
  })))).digest('hex');
  return { schemaVersion: 2, profile, checks: selected, missingCovers: missing, fingerprint };
}

function tail(value, maximum = 5000) {
  const text = String(value ?? '');
  return { text: text.slice(-maximum), bytes: Buffer.byteLength(text), truncated: text.length > maximum };
}

function executeOne(check, cwd, timeoutMs) {
  const started = Date.now();
  const result = spawnSync(check.command, check.args, {
    cwd, encoding: 'utf8', windowsHide: true, shell: false,
    timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024
  });
  return {
    name: check.name,
    status: result.status,
    durationMs: Date.now() - started,
    stdout: tail(result.stdout),
    stderr: tail(result.stderr),
    error: result.error?.message ?? null,
    covers: check.covers ?? [],
    source: check.source,
    sideEffect: check.sideEffect,
    cacheable: check.cacheable === true
  };
}

export function executeCheckPlan(plan, options = {}) {
  if ((plan.checks ?? []).some((check) => check.sideEffect === 'external')) {
    throw new Error('自动检查禁止执行外部写入');
  }
  let budget = createBudget(options.budget ?? { mode: plan.profile });
  const results = [];
  const cacheFile = options.cacheFile ?? path.join(options.stateRoot ?? process.cwd(), 'check-cache.json');

  for (const check of plan.checks ?? []) {
    const decision = budgetDecision(budget);
    if (!decision.allowed) {
      return { ok: false, status: 'unavailable', stopReason: 'budget', results, budget };
    }
    const key = checkCacheKey({
      changeFingerprint: options.changeFingerprint,
      inputCycle: options.inputCycle ?? 0,
      command: check.command,
      args: check.args,
      cwd: options.cwd,
      dependencyFingerprint: options.dependencyFingerprint,
      configFingerprint: options.configFingerprint,
      environmentIdentity: options.environmentIdentity
    });
    if (cacheEligible(check)) {
      const cached = lookupCheckCache(cacheFile, key);
      if (cached?.status === 0 && !cached.error) {
        results.push({ ...cached, reused: true, cacheKey: key, durationMs: 0 });
        continue;
      }
    }
    const timeout = Math.max(1, Math.min(Number(check.timeoutMs ?? 600_000), remainingBudget(budget)));
    const result = executeOne(check, options.cwd, timeout);
    budget = consumeBudget(budget, result.durationMs);
    result.cacheKey = key;
    result.reused = false;
    results.push(result);
    if (cacheEligible(check) && result.status === 0 && !result.error) saveCheckCache(cacheFile, key, result);
    if (result.status !== 0 || result.error) {
      return { ok: false, status: result.error?.includes('timed out') ? 'unavailable' : 'failed', results, budget };
    }
  }
  const ok = results.length === (plan.checks ?? []).length && results.every((item) => item.status === 0 && !item.error);
  return { ok, status: ok ? 'passed' : 'unavailable', results, budget };
}
