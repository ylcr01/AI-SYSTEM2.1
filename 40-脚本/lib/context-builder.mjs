import fs from 'node:fs';
import path from 'node:path';
import { publicContext, resolveContext, SYSTEM_ROOT } from './registry.mjs';
import { loadQualityContext } from './quality-registry.mjs';
import { classifyTask } from './task-policy.mjs';

function inferRole(context, intent) {
  const registered = context.module?.role ?? context.template?.role;
  if (registered) return registered;
  if (/服务端|后端|API|数据库|server|backend/iu.test(intent)) return 'server';
  if (/移动|小程序|App|uni-app/iu.test(intent)) return 'app';
  if (/文档|README|documentation/iu.test(intent)) return 'docs';
  if (/部署|环境|运维|deploy/iu.test(intent)) return 'ops';
  if (/网页|前端|页面|Vue|React|Web/iu.test(intent)) return 'web';
  return null;
}

function addExisting(list, file) {
  if (file && fs.existsSync(file) && fs.statSync(file).isFile() && !list.includes(path.resolve(file))) list.push(path.resolve(file));
}

export function buildContext(options = {}) {
  const intent = String(options.intent ?? '').trim();
  const acceptance = String(options.acceptance ?? '').trim();
  const context = resolveContext(options);
  const executionTarget = path.resolve(context.modulePath ?? context.projectPath ?? context.templatePath ?? context.gitRoot ?? context.cwd);
  const role = inferRole(context, intent);
  const classification = options.classification ?? classifyTask({ intent, acceptance, tracked: options.tracked });
  const facts = [];
  if (context.projectPath) {
    addExisting(facts, path.join(context.projectPath, context.project?.entrypoints?.agents ?? 'AGENTS.md'));
    addExisting(facts, path.join(context.projectPath, '.ai', 'contract.md'));
    addExisting(facts, path.join(context.projectPath, '.ai', 'quality.json'));
  }
  if (context.modulePath) {
    addExisting(facts, path.join(context.modulePath, 'AGENTS.md'));
    addExisting(facts, path.join(context.modulePath, '.ai', 'contract.md'));
  }
  if (context.templatePath) {
    addExisting(facts, path.join(context.templatePath, context.template?.entrypoints?.agents ?? 'AGENTS.md'));
    addExisting(facts, path.join(context.templatePath, context.template?.quality?.manifest ?? '.ai/quality.json'));
  }
  if (context.gitRoot && path.resolve(context.gitRoot) === path.resolve(SYSTEM_ROOT)) addExisting(facts, path.join(SYSTEM_ROOT, 'AGENTS.md'));

  const quality = loadQualityContext({
    role, intent,
    structureImpact: classification.structureImpact,
    explicitSkills: options.skills ?? []
  });
  return {
    schemaVersion: 2,
    context: publicContext(context),
    executionTarget: { targetPath: executionTarget },
    role,
    classification,
    projectFacts: facts,
    quality,
    filesToRead: [...new Set([...facts, ...quality.files])],
    next: [
      '先读取项目事实和目标代码',
      classification.structureImpact === 'structural' ? '读取一个主要 Contract 和一个 Active Canonical' : '保持局部，不默认加载 Canonical',
      '工程先验用于保底，当前事实冲突时以项目为准',
      '模型自行决定验证方式和是否使用额外 Agent'
    ]
  };
}
