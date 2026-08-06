import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, requiredArg } from './lib/args.mjs';
import { validateEvidenceSet } from './lib/evidence.mjs';

const args = parseArgs(process.argv.slice(2));
try {
  const file = path.resolve(requiredArg(args, 'file'));
  const value = JSON.parse(fs.readFileSync(file, 'utf8'));
  const evidence = Array.isArray(value) ? value : [value];
  const result = validateEvidenceSet(evidence, {
    taskId: requiredArg(args, 'task-id'),
    changeFingerprint: requiredArg(args, 'change-fingerprint'),
    inputCycle: Number(args['input-cycle'] ?? 0),
    changeComputedAt: args['change-computed-at'] ?? null,
    gitRoot: args['git-root'] ?? process.cwd()
  });
  console.log(JSON.stringify(result, null, 2));
  if (result.invalid.length) process.exitCode = 1;
} catch (error) {
  console.error(`Evidence 校验失败: ${error.message}`);
  process.exitCode = 1;
}
