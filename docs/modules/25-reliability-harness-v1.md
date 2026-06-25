# 模块 25：Reliability Harness v1

## 目标

把 RuntimeHarness 从「只管 round budget 和重复工具调用」演进为一个**用具名组件 +
hook 协议组合出来的运行控制层**：可靠性策略不再以 if/else 散落在 `run_round` 里，
而是按 `RoundHook` 协议组成一条可观察、可扩展的责任链。

## 架构

### 责任链布局（`harness/` 包）

```
harness/
├── hooks.py            # RoundHook 协议、RoundHookContext、HookOutcome、HookChainOutcome、BaseRoundHook
├── circuit_breaker.py  # CircuitBreaker(BaseRoundHook) — 工具签名重复检测
├── stall_detector.py   # StallDetector(BaseRoundHook) — 空轮检测
├── tripwire.py         # HallucinationTripwire(BaseRoundHook) — artifact 引用完整性
├── retry_budget.py     # RetryBudget — 重试计数器（不是 hook，被 _decide 咨询）
├── checkpoint.py       # CheckpointStore / InMemoryCheckpointStore / CheckpointRecovery
└── runtime.py          # RuntimeHarness — 薄编排，串 hook 链 + _decide
```

### `RoundHook` 协议

```python
class RoundHook(Protocol):
    def before_round(self, ctx: RoundHookContext, state: AgentState) -> None: ...
    def after_round(
        self,
        ctx: RoundHookContext,
        result: AgentRoundResult,
        signed_tool_calls: list[ToolCall],
        tool_results: list[ToolResult],
    ) -> HookOutcome: ...
```

`HookOutcome` 是不可变小对象，hook 只能返回两类信息：

- `extra_signals: tuple[str, ...]` — 拼进当轮 signal 列表（journal + `_decide` 可见）
- `force_decision: HarnessDecision | None` — 抢占 `_decide` 默认结果

每轮 `HookChainOutcome.collect(...)` 聚合所有 hook 的输出，`_decide` 优先级：
**forced abort > forced rework > 原有规则机**。

### 当前实现

| 组件 | 文件 | 是 hook？ | 作用 | 触发 signal |
|---|---|---|---|---|
| `CircuitBreaker` | circuit_breaker.py | ✅ | 同签名工具调用 ≥3 次直接 abort | `repeated_tool_call` |
| `StallDetector` | stall_detector.py | ✅ | 空轮（未完成 + 无 tool + 无 artifact + 非 rework_required）打标 | `stalled_round` |
| `HallucinationTripwire` | tripwire.py | ✅ | 新产 claim/report 的 `source_ids`/`claim_ids` 在 ArtifactStore 解析失败 → abort | `tripwire:dangling_source:<id>` / `tripwire:dangling_claim:<id>` |
| `RetryBudget` | retry_budget.py | ❌ | 按 `(run_id, agent, reason)` 累计重试次数；超 `max_retries` 时让 `_decide` 切换 retry→stop | `max_errors_tolerated` |
| `CheckpointRecovery` | checkpoint.py | ❌ | 每轮结束写 `{round, signals, memory}`；下一次 `run_agent` 跳到 latest.round+1 并把 memory 灌回 `state.memory` | `resumed_from_checkpoint:<id>`、`resumed_memory_keys:<n>` |

### `HallucinationTripwire` vs `ReviewerAgent._verify_claim_support` 的分工

| 维度 | Tripwire（本模块） | Reviewer 的 cross-check |
|---|---|---|
| 检查类型 | 结构性：id 是否在 ArtifactStore 里能解析 | 语义性：source 内容是否真的支持 claim |
| 触发时机 | 每轮 `after_round`，artifact 一产出立即 | reviewer 阶段，所有 artifact 都成型后 |
| 成本 | 零 LLM，纯 dict 查找 | 每条 claim 一次 LLM 调用 |
| 后果 | `force_decision="abort"` 立即停 | 发非阻塞 `unsupported_claim` advisory，走 approved_with_caveats |
| 漏检场景 | claim 引用真实存在但**内容不支持** | source_id 写错 → 漏（语义 LLM 拿不到原文） |

两者互补：tripwire 截住 typo、race、上游 rework 删除导致的 dangling reference；
reviewer 截住 LLM 编造的"看起来对但实际不在原文里"的内容。

### `RuntimeHarness` 公共构造

```python
RuntimeHarness(
    journal, tool_runtime,
    checkpoints=None,
    repeated_tool_limit=3,
    max_retries=2,
    artifacts: ArtifactStore | None = None,   # 给就启用 tripwire
    extra_hooks: list[RoundHook] | None = None,  # 外部追加自定义 hook
)
```

`Orchestrator._default_harness(journal, artifacts)` 默认把 `self.artifacts`
透传进去，所以默认编排路径自动启用 tripwire。测试用 fixture 可以选择不传
artifacts，向后兼容。

## 当前取舍

- **`force_decision` 抢占**：只允许 abort/rework 抢占，不允许抢占 `stop`（防止
  hook 把"还有事要做"硬改成"已完成"）。
- **Tripwire 不会自愈**：发现 dangling reference 就 abort，让 ReworkLoop 决定怎么修。
- **Checkpoint memory 是浅拷贝**：因为 `state_memory["tool_results"]` 每轮整体替换，
  深拷贝是浪费；如果未来 agent 改成增量更新 memory，需要再评估。
- **RetryBudget 不是 hook**：因为它需要在 `_decide` 内部被同步咨询（"还有 retry
  额度吗？"），做成 hook 会反向耦合。
- **Circuit Breaker 阈值是 hard limit**：第 N 次 hit 直接 abort，没做指数退避。
  本地同步流程不需要 backoff。

## 测试

- `tests/unit/test_runtime_harness.py`（15 tests）+ `test_reliability_harness_v1.py`
  （3 tests）= 18 个老测试**0 改动**全过，证明行为完全保持。
- 新增 `tests/unit/harness/` 5 个文件、23 个测试：
  - `test_circuit_breaker.py` — 阈值触发 / 跨 run 隔离 / 不同 signature 独立
  - `test_stall_detector.py` — 各类正/反例
  - `test_hallucination_tripwire.py` — 4 个 hook 单测 + 2 个 harness 集成测
  - `test_checkpoint_recovery.py` — memory 快照保存/恢复 / legacy checkpoint 兼容 / 整 harness resume
  - `test_round_hooks.py` — HookChainOutcome 聚合 / before+after 顺序 / forced_decision 抢占

## 完成标准

- `grep -rn "^class CircuitBreaker\|^class StallDetector\|^class HallucinationTripwire\|^class RoundHook\|^class CheckpointRecovery\|^class RetryBudget" src/` 共 7 行命中（含 RoundHookContext）。
- 老测试 0 改动通过；新测试 23 个全部绿色。
- 默认 Orchestrator 路径开启 tripwire 后回归仍 315 pass + 23 新 = 338，无回归。
