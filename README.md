# AI-SYSTEM V2.1

AI-SYSTEM V2.1 是面向强推理模型的个人软件生产增强系统。

它融合：

- V2.0 的双内核、三条权威链、Contract、Canonical 和三维任务模型；
- V2.0.1 的 Scope、结构化 Evidence、Delivery Gate 和 Review 真实性加固；
- V1.1 的总验证预算、成功缓存、输入周期、失败重试约束、检查前后 ChangeSet 与真实工程经验。

## 最终原则

- 强模型自主理解、设计、实现和选择验证方法。
- 系统只硬控身份、Scope、ChangeSet、授权、Evidence 新鲜度、状态真实性和用户验收。
- 额外 Agent 不是默认流程；未特别说明时由模型自行决定是否使用。
- UI 文件不自动要求 Browser；只有用户可观察行为变化且低成本 Evidence 不足时才需要。
- 任何模型补偿规则都必须能够人工观察、降级和退役。

## 日常命令

```powershell
node ./40-脚本/task.mjs 准备 --cwd <项目路径> --intent "<摘要>" --acceptance "<验收>" --scope "."
node ./40-脚本/task.mjs 交付 --task-id <编号> --evidence-file <evidence.json>
node ./40-脚本/task.mjs 验收 --task-id <编号> --decision 通过
```

辅助命令：

```powershell
npm run check
npm test
node ./40-脚本/build-context.mjs --cwd <项目路径> --intent "<摘要>"
node ./40-脚本/run-checks.mjs --cwd <项目路径> --profile standard
node ./40-脚本/manage-registry.mjs list
```

## 状态

当前代码包为 V2.1.0 可运行基线。是否标记长期 `stable`，仍应经过真实任务数据验证。
