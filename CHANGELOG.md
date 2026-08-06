# Changelog

## 2.1.0

- 统一 V2.0 架构、V2.0.1 可信门禁与 V1.1 实战行为资产。
- 新增唯一 V5 State Manager 和 stateRevision。
- 新增总验证预算、无副作用成功缓存、输入周期和失败重试保护。
- 交付前后重新计算 ChangeSet，检查改变输入时使旧 Evidence 失效。
- 根据真实 ChangeSet 重新评估风险。
- UI 文件不再自动触发 Browser。
- 独立 Agent 不再是默认流程；由模型自行判断，显式要求优先。
- Review 仅在用户或项目明确要求时成为 Gate。
- 新增 29 项自动测试和完整 CLI 场景。
