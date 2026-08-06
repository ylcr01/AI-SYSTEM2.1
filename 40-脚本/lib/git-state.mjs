import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { runGit, pathContains } from './registry.mjs';

function hashFile(file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return null;
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function statusEntries(gitRoot) {
  const raw = runGit(gitRoot, ['status', '--porcelain=v1', '-z', '--untracked-files=all']);
  if (raw === null) return [];
  const fields = raw.split('\0');
  const entries = [];
  for (let index = 0; index < fields.length; index += 1) {
    const row = fields[index];
    if (!row || row.length < 4) continue;
    const status = row.slice(0, 2);
    const target = row.slice(3).replaceAll('\\', '/');
    entries.push({ path: target, status, hash: hashFile(path.join(gitRoot, target)) });
    if (/[RC]/u.test(status)) {
      const original = fields[index + 1];
      if (original) entries.push({ path: original.replaceAll('\\', '/'), status: 'D ', hash: null });
      index += 1;
    }
  }
  return entries.sort((a, b) => a.path.localeCompare(b.path));
}

function fingerprint(entries) {
  return crypto.createHash('sha256').update(JSON.stringify(
    [...entries].map((item) => ({ path: item.path, status: item.status ?? null, hash: item.hash ?? null }))
      .sort((a, b) => a.path.localeCompare(b.path))
  )).digest('hex');
}

export function captureBaseline(gitRoot) {
  if (!gitRoot) return null;
  const files = statusEntries(gitRoot);
  return {
    schemaVersion: 2,
    gitRoot: path.resolve(gitRoot),
    head: runGit(gitRoot, ['rev-parse', 'HEAD']),
    files,
    fingerprint: fingerprint(files),
    capturedAt: new Date().toISOString()
  };
}

export function computeChangeSet(baseline) {
  if (!baseline?.gitRoot) return null;
  const gitRoot = baseline.gitRoot;
  const before = new Map((baseline.files ?? []).map((item) => [item.path, item]));
  const current = new Map(statusEntries(gitRoot).map((item) => [item.path, item]));
  const paths = new Set([...before.keys(), ...current.keys()]);
  const changed = [];
  for (const filePath of paths) {
    const left = before.get(filePath) ?? null;
    const right = current.get(filePath) ?? null;
    if (JSON.stringify(left) !== JSON.stringify(right)) changed.push({ path: filePath, before: left, after: right });
  }
  const currentHead = runGit(gitRoot, ['rev-parse', 'HEAD']);
  if (baseline.head && currentHead && baseline.head !== currentHead) {
    const committed = runGit(gitRoot, ['diff', '--name-status', '-z', baseline.head, currentHead, '--']) ?? '';
    const fields = committed.split('\0');
    for (let i = 0; i < fields.length;) {
      const status = fields[i++];
      if (!status) continue;
      if (/^[RC]/u.test(status)) i += 1;
      const target = fields[i++];
      if (target && !changed.some((item) => item.path === target)) {
        changed.push({ path: target.replaceAll('\\', '/'), before: null, after: { status, hash: hashFile(path.join(gitRoot, target)) } });
      }
    }
  }
  const files = changed.sort((a, b) => a.path.localeCompare(b.path));
  return {
    schemaVersion: 2,
    gitRoot,
    baselineHead: baseline.head,
    currentHead,
    files,
    fingerprint: fingerprint(files.map((item) => ({
      path: item.path,
      status: item.after?.status ?? 'D ',
      hash: item.after?.hash ?? null
    }))),
    computedAt: new Date().toISOString()
  };
}

export function normalizeScope(executionTarget, scopeValue, gitRoot) {
  const value = scopeValue ?? '.';
  const absolute = path.resolve(executionTarget, value);
  if (!pathContains(gitRoot, absolute)) throw new Error('授权 Scope 必须位于当前 Git Root 内');
  return {
    base: 'git-root',
    path: path.relative(gitRoot, absolute).replaceAll('\\', '/') || '.',
    absolute
  };
}

export function assertChangeSetWithinScope(changeSet, scope) {
  if (!changeSet || !scope) return true;
  const base = scope.absolute ?? path.resolve(changeSet.gitRoot, scope.path ?? '.');
  const outside = changeSet.files.filter((item) => !pathContains(base, path.resolve(changeSet.gitRoot, item.path)));
  if (outside.length) throw new Error(`ChangeSet 越出授权范围: ${outside.map((x) => x.path).join(', ')}`);
  return true;
}

export function userChangesRemainIsolated(baseline, changeSet) {
  if (!baseline || !changeSet) return { ok: true, overwritten: [] };
  const original = new Map((baseline.files ?? []).map((item) => [item.path, item]));
  const overwritten = changeSet.files.filter((item) => {
    const existing = original.get(item.path);
    return existing && item.before && existing.hash !== item.after?.hash;
  }).map((item) => item.path);
  return { ok: overwritten.length === 0, overwritten };
}
