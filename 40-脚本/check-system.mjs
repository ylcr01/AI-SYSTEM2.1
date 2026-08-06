import fs from 'node:fs';
import path from 'node:path';
import { SYSTEM_ROOT, loadRegistry, validateRegistry } from './lib/registry.mjs';

const required = [
  'package.json', 'README.md', 'AGENTS.md', '.ai/checks.json',
  '10-注册表/projects.json', '10-注册表/templates.json',
  '20-能力模块/00-质量宪法.md', '20-能力模块/10-通用工程契约.md',
  '30-知识库/索引.json',
  '40-脚本/task.mjs', '40-脚本/lib/state-manager.mjs',
  '40-脚本/lib/evidence.mjs', '40-脚本/lib/verification-budget.mjs',
  '40-脚本/lib/check-cache.mjs', '40-脚本/lib/task-runner.mjs',
  '50-检查规则/10-通用检查.md', '50-检查规则/20-高风险检查.md',
  '80-运行记录/README.md'
];

const errors = [];
for (const file of required) if (!fs.existsSync(path.join(SYSTEM_ROOT, file))) errors.push(`${file}: 缺少`);
const packageJson = JSON.parse(fs.readFileSync(path.join(SYSTEM_ROOT, 'package.json'), 'utf8'));
if (packageJson.version !== '2.1.0') errors.push('package.json: 版本必须为 2.1.0');
const registry = loadRegistry();
const validation = validateRegistry(registry);
errors.push(...validation.errors.map((item) => `${item.location}: ${item.message}`));

const taskPolicy = fs.readFileSync(path.join(SYSTEM_ROOT, '40-脚本/lib/task-policy.mjs'), 'utf8');
if (/autoSpawn|verifierRequirement|secondaryReviewPending/u.test(taskPolicy)) {
  errors.push('task-policy: 禁止自动独立 Agent 策略');
}
const highRisk = fs.readFileSync(path.join(SYSTEM_ROOT, '50-检查规则/20-高风险检查.md'), 'utf8');
if (!/不自动要求独立 Agent/u.test(highRisk)) errors.push('高风险规则必须明确不自动要求独立 Agent');

const knowledgeIndex = JSON.parse(fs.readFileSync(path.join(SYSTEM_ROOT, '30-知识库/索引.json'), 'utf8'));
for (const route of knowledgeIndex.routes ?? []) {
  if (!['active','observe','retired'].includes(route.lifecycle)) errors.push('知识生命周期无效');
  for (const file of route.read ?? []) if (!fs.existsSync(path.join(SYSTEM_ROOT, '30-知识库', file))) errors.push(`知识文件不存在: ${file}`);
}

const result = {
  ok: errors.length === 0,
  version: packageJson.version,
  filesChecked: required.length,
  skills: fs.readdirSync(path.join(SYSTEM_ROOT, '20-能力模块'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(SYSTEM_ROOT, '20-能力模块', entry.name, 'SKILL.md'))).length,
  knowledgeRoutes: knowledgeIndex.routes?.length ?? 0,
  registryWarnings: validation.warnings,
  errors
};
console.log(JSON.stringify(result, null, 2));
if (!result.ok) process.exitCode = 1;
