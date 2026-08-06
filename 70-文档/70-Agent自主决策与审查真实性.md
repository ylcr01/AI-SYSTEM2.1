# Agent 自主决策与审查真实性

## 1. 最终调整

独立 Agent 不再是系统默认方案。

之前考虑独立 Agent，是为了避免开发者自己验证自己时沿用同一错误假设。这个风险真实存在，但额外 Agent 也可能：

- 共享同类模型偏差；
- 重新理解错误；
- 重复已有测试；
- 读取过多上下文；
- 增加时间和 Token；
- 产生新的协调状态；
- 让简单任务变重；
- 给出看似独立但没有新信息的结论。

因此最终版不把它做成固定流程。

## 2. 模型自主权

未有特别说明时，当前模型自行决定：

- 是否自行完成测试；
- 是否需要额外 Agent；
- 是否需要不同模型；
- 是否只使用确定性工具；
- 是否需要用户参与；
- 是否需要代码审查；
- 是否需要 Browser；
- 是否需要更多测试。

系统不设置自动触发条件。

## 3. 用户要求优先

### 用户明确要求独立 Agent

模型应按要求使用，并记录：

- Implementer Actor；
- Implementer Session；
- Reviewer Actor；
- Reviewer Session；
- Review Package；
- Provenance；
- Findings；
- Result。

### 用户明确不使用额外 Agent

不得启动。

### 用户未说明

由模型自行判断。

## 4. Review 类型

```text
self
tool
independent-agent
user
external
```

### self

同一 Agent 对自己的工作进行检查。

允许，并且很多任务足够。

### tool

确定性工具、测试、编译、Browser 自动化等。

### independent-agent

另一个 Agent 或模型主体。

### user

用户验收或人工业务判断。

### external

外部 CI、审计系统或第三方验证。

## 5. 真实性约束

系统不要求独立，但禁止虚假独立。

如果 `kind=independent-agent`：

- Reviewer Actor 必须不同；
- Reviewer Session 必须不同；
- 必须有 Provenance；
- Review 必须晚于 Review Package；
- Review Package 必须绑定当前 ChangeSet；
- 旧 Review 不能证明新 ChangeSet。

如果不满足，只能记录为 `self` 或无效 Review。

## 6. Review 与交付关系

### 默认

Review 是可选 Evidence，不是独立 Gate。

### 用户特别说明

用户可要求：

- 必须独立 Agent；
- 必须人工 Review；
- 必须特定 Reviewer；
- 必须双模型；
- 不允许额外 Agent。

此时要求进入 Task Authorization / Acceptance，成为任务门禁。

### 外部政策

项目或组织 Contract 可以要求 Review，但必须是项目事实，不能由中央系统默认推断。

## 7. 不增加的状态与字段

不增加：

- verifierRequirement；
- preferredVerifier；
- autoSpawn；
- verifierQueue；
- secondaryReviewPending；
- multiAgentConsensus；
- agentVote；
- agentConfidenceAverage。

只在实际发生 Review 时保存一个 Review Record。

## 8. 最终理念

> 独立 Agent 是模型可以选择的工具，不是系统用来代替模型判断的新流程。

> 系统不保证“用了两个 Agent 就更正确”，系统只保证任何 Review 不会被虚假描述，并且 Evidence 必须绑定当前任务事实。
