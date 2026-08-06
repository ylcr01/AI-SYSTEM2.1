import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function atomicWriteText(target, content, pendingRoot = null) {
  const absolute = path.resolve(target);
  const parent = path.dirname(absolute);
  const pending = path.resolve(pendingRoot ?? path.join(parent, '.pending'));
  fs.mkdirSync(parent, { recursive: true });
  fs.mkdirSync(pending, { recursive: true });
  const temporary = path.join(pending, `${crypto.randomUUID()}.tmp`);
  try {
    fs.writeFileSync(temporary, content, { encoding: 'utf8', flag: 'wx' });
    fs.renameSync(temporary, absolute);
  } catch (error) {
    try { fs.rmSync(temporary, { force: true }); } catch {}
    throw error;
  }
  return absolute;
}

export function atomicWriteJson(target, value, pendingRoot = null) {
  return atomicWriteText(target, JSON.stringify(value, null, 2) + '\n', pendingRoot);
}

export function appendJsonLine(target, value) {
  const absolute = path.resolve(target);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.appendFileSync(absolute, JSON.stringify(value) + '\n', 'utf8');
}
