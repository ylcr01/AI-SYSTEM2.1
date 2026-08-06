import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteJson } from './atomic-file.mjs';

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  }
  return value;
}

export function checkCacheKey(input = {}) {
  return crypto.createHash('sha256').update(JSON.stringify(canonical({
    changeFingerprint: input.changeFingerprint,
    inputCycle: input.inputCycle ?? 0,
    command: input.command,
    args: input.args ?? [],
    cwd: input.cwd,
    runtime: input.runtime ?? { node: process.version, platform: process.platform, arch: process.arch },
    dependencyFingerprint: input.dependencyFingerprint ?? null,
    configFingerprint: input.configFingerprint ?? null,
    environmentIdentity: input.environmentIdentity ?? null
  }))).digest('hex');
}

export function cacheEligible(check) {
  return check?.cacheable === true && check?.sideEffect === 'none';
}

export function loadCheckCache(file) {
  if (!fs.existsSync(file)) return { schemaVersion: 1, entries: {} };
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    return value?.schemaVersion === 1 && value.entries ? value : { schemaVersion: 1, entries: {} };
  } catch {
    return { schemaVersion: 1, entries: {} };
  }
}

export function lookupCheckCache(file, key) {
  return loadCheckCache(file).entries[key] ?? null;
}

export function saveCheckCache(file, key, result) {
  const value = loadCheckCache(file);
  value.entries[key] = { ...result, savedAt: new Date().toISOString() };
  atomicWriteJson(file, value, path.join(path.dirname(file), '.pending'));
  return value.entries[key];
}
