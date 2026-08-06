import { parseArgs, listArg, requiredArg } from './lib/args.mjs';
import {
  prepareTask, deliverTask, acceptTask, saveTask, cancelTask, readTask, listTasks
} from './lib/task-runner.mjs';

const args = parseArgs(process.argv.slice(2));
const aliases = new Map([
  ['prepare', '准备'], ['deliver', '交付'], ['accept', '验收'],
  ['show', '查看'], ['list', '列表'], ['save', '保存'], ['cancel', '取消']
]);
const action = aliases.get(args._[0]) ?? args._[0] ?? '帮助';

function output(result) {
  console.log(JSON.stringify(result?.task ?? result, null, 2));
}

function help() {
  console.log(`AI-SYSTEM V2.1：
  准备 --cwd <path> --intent <text> [--acceptance <text>] [--scope <relative>]
  交付 --task-id <id> [--evidence-file <json>] [--review-file <json>]
       [--no-auto-checks] [--input-change <type> --input-change-reason <text>]
       [--diagnostic-retry] [--observable-browser-behavior]
  验收 --task-id <id> --decision 通过|退回
  保存 --task-id <id>
  查看 --task-id <id>
  列表
  取消 --task-id <id>

额外 Agent 不是默认流程。用户未特别说明时，由当前模型自行决定。`);
}

try {
  if (action === '准备') {
    output(prepareTask({
      stateRoot: args['state-root'],
      cwd: args.cwd ?? process.cwd(),
      intent: requiredArg(args, 'intent'),
      acceptance: listArg(args.acceptance),
      scope: args.scope ?? '.',
      projectId: args.project,
      skills: listArg(args.skill),
      tracked: args.ephemeral !== true,
      handoffRequired: args.handoff === true,
      budgetMs: args['budget-ms'] ? Number(args['budget-ms']) : undefined,
      nonGoals: listArg(args['non-goal']),
      explicitReviewRequirement: args['require-review']
        ? { kind: String(args['require-review']), description: args['review-description'] ?? '用户明确要求 Review' }
        : null
    }));
  } else if (action === '交付') {
    output(deliverTask({
      stateRoot: args['state-root'],
      taskId: requiredArg(args, 'task-id'),
      evidenceFile: args['evidence-file'],
      reviewFile: args['review-file'],
      autoChecks: args['no-auto-checks'] !== true,
      inputChange: args['input-change'],
      inputChangeReason: args['input-change-reason'],
      diagnosticRetry: args['diagnostic-retry'] === true,
      observableBrowserBehavior: args['observable-browser-behavior'] === true,
      environmentIdentity: args.environment ?? null,
      residualRisks: listArg(args.risk)
    }));
  } else if (action === '验收') {
    output(acceptTask({
      stateRoot: args['state-root'],
      taskId: requiredArg(args, 'task-id'),
      decision: requiredArg(args, 'decision'),
      note: args.note
    }));
  } else if (action === '保存') {
    output(saveTask({ stateRoot: args['state-root'], taskId: requiredArg(args, 'task-id') }));
  } else if (action === '取消') {
    output(cancelTask({ stateRoot: args['state-root'], taskId: requiredArg(args, 'task-id'), note: args.note }));
  } else if (action === '查看') {
    output(readTask({ stateRoot: args['state-root'], taskId: requiredArg(args, 'task-id') }));
  } else if (action === '列表') {
    output(listTasks({ stateRoot: args['state-root'] }));
  } else {
    help();
  }
} catch (error) {
  console.error(`任务失败: ${error.message}`);
  process.exitCode = 1;
}
