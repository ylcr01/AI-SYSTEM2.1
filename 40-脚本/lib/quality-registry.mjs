import fs from 'node:fs';
import path from 'node:path';
import { SYSTEM_ROOT } from './registry.mjs';

const ROLE_SKILL = { web: 'develop-web', app: 'develop-app', server: 'develop-server', docs: 'write-documentation', ops: 'operate-environments' };
const INTENT_SKILLS = [
  ['clarify-requirements', /需求|范围|验收|requirement/iu],
  ['design-product', /产品|功能规划|product/iu],
  ['design-ui', /界面|交互|视觉|\bui\b|\bux\b/iu],
  ['integrate-systems', /联调|跨仓|第三方|集成|integration/iu],
  ['operate-environments', /环境|发布|部署|容器|网关|deploy|runtime/iu],
  ['write-documentation', /文档|README|架构说明|documentation/iu],
  ['curate-knowledge', /经验|知识|复盘|knowledge/iu]
];

function existing(file) {
  return file && fs.existsSync(file) && fs.statSync(file).isFile() ? path.resolve(file) : null;
}

function selectSkills(role, intent, explicit = []) {
  if (explicit.length) return [...new Set(explicit)];
  const result = [];
  if (ROLE_SKILL[role]) result.push(ROLE_SKILL[role]);
  for (const [name, pattern] of INTENT_SKILLS) if (pattern.test(intent)) result.push(name);
  // This is a default context budget, not a hard validity rule.
  return [...new Set(result)].slice(0, 2);
}

function loadIndex(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function selectExemplar(skillRoot, intent, structureImpact) {
  if (structureImpact !== 'structural') return null;
  const index = loadIndex(path.join(skillRoot, '样板', '索引.json'));
  const normalized = intent.toLowerCase();
  const candidates = (index?.exemplars ?? []).filter((item) => item.status === 'active' && !item.supersededBy)
    .map((item) => ({
      item,
      score: (item.keywords ?? []).filter((keyword) => normalized.includes(String(keyword).toLowerCase())).length
    }))
    .sort((a, b) => b.score - a.score);
  const selected = candidates[0]?.item;
  if (!selected) return null;
  const files = (selected.read ?? []).map((file) => existing(path.join(skillRoot, '样板', file))).filter(Boolean);
  return { ...selected, files };
}

function selectExperience(intent) {
  const root = path.join(SYSTEM_ROOT, '30-知识库');
  const index = loadIndex(path.join(root, '索引.json'));
  const normalized = intent.toLowerCase();
  const route = (index?.routes ?? []).filter((item) => item.lifecycle === 'active')
    .map((item) => ({
      item,
      score: (item.keywords ?? []).filter((word) => normalized.includes(String(word).toLowerCase())).length
    }))
    .filter((item) => item.score > 0).sort((a, b) => b.score - a.score)[0]?.item;
  return route ? (route.read ?? []).map((file) => existing(path.join(root, file))).filter(Boolean).slice(0, 1) : [];
}

export function loadQualityContext(input = {}) {
  const skills = selectSkills(input.role, input.intent ?? '', input.explicitSkills ?? []);
  const files = [];
  const contracts = [];
  const exemplars = [];
  for (const skill of skills) {
    const root = path.join(SYSTEM_ROOT, '20-能力模块', skill);
    const skillFile = existing(path.join(root, 'SKILL.md'));
    if (skillFile) files.push(skillFile);
    if (input.structureImpact === 'structural') {
      const contract = existing(path.join(root, 'CONTRACT.md'));
      if (contract) { contracts.push(contract); files.push(contract); }
      const exemplar = selectExemplar(root, input.intent ?? '', input.structureImpact);
      if (exemplar && exemplars.length === 0) {
        exemplars.push(exemplar);
        files.push(...exemplar.files);
      }
    }
  }
  const experiences = selectExperience(input.intent ?? '');
  files.push(...experiences);
  return { skills, files: [...new Set(files)], contracts, exemplars, experiences };
}
