# 学习文档 25：Reliability Harness v1（命名组件版）

## 一句话

`RuntimeHarness` 不再是一坨 if/else，而是一条 `RoundHook` 责任链 + 一个决策机：
4 个具名可靠性组件（CircuitBreaker / StallDetector / HallucinationTripwire /
CheckpointRecovery）+ 1 个被决策机咨询的 RetryBudget。

## 为什么这么做

多 Agent 系统失败时的痛点不是「跑挂了」，而是**回答不了三个问题**：

1. 这次失败到底是因为重复调用、空转、引用幻觉、还是工具错误？
2. 为什么决定 abort 而不是 retry？
3. 能不能改一个策略而不动核心循环？

把内联逻辑提成命名组件 + hook 协议直接对应这三个问题：
- 每个失败模式有一个**专门组件**，对应一类 signal，journal 里就能看出
- `_decide` 优先级清单短小到能背：forced abort > forced rework > completed → stop
  > rework_required → rework > non_retryable_error → abort > circuit_breaker → abort
  > 有错+有进展 → continue > stall/error → retry/stop
- 加新策略只需要写一个 `RoundHook`，不动 runtime.py

## 4 个组件 + 1 个咨询体的最短描述

| 组件 | grep 入口 | 一句话 |
|---|---|---|
| `CircuitBreaker` | `src/competitive_intel_agents/harness/circuit_breaker.py:44` | 同签名工具调用累计到阈值 → force_decision="abort" + signal `repeated_tool_call` |
| `StallDetector` | `harness/stall_detector.py:39` | 空轮（无 completed、无 tool、无 artifact、非 rework_required）→ signal `stalled_round`，是否 retry 由 RetryBudget 决定 |
| `HallucinationTripwire` | `harness/tripwire.py:62` | 新产 claim/report 引用的 source_id/claim_id 在 ArtifactStore 解析失败 → force_decision="abort"，零 LLM 成本 |
| `CheckpointRecovery` | `harness/checkpoint.py:68` | 每轮把 `{round, signals, memory}` 落盘；下次 `run_agent` 跳到 latest.round+1 并把 memory 灌回 state.memory |
| `RetryBudget` | `harness/retry_budget.py:32` | 按 `(run_id, agent, reason)` 三元组计数，超 `max_retries` 后让 `_decide` 把 retry 切成 stop |

## Java 类比（按你背景偏好）

- **`RoundHook` 协议** ≈ Servlet `Filter` / Spring AOP 的 `@Around` advice：
  把横切关注点（指标、熔断、检查）从主流程里剥离。
- **`CircuitBreaker`** ≈ Resilience4j 的 `CircuitBreaker`，但简化成"计数 + 阈值"，
  没有 half-open 状态，因为同步本地流程不需要冷启动恢复。
- **`HallucinationTripwire`** ≈ Bean Validation `@Valid` + JPA 的 referential
  integrity：构造时校验非空（`AnalysisClaim.__post_init__`），运行时校验外键
  解析（tripwire）。
- **`CheckpointRecovery`** ≈ Spring Batch `ExecutionContext` 持久化 + Step 级
  resume：把状态以 dict 形式跟 step（round）绑定，重启时整段灌回。
- **`RetryBudget`** ≈ Spring Retry 的 `RetryTemplate(maxAttempts=N)`，但 key
  按 reason 分桶，stall 和 error 各有独立配额。

## 关键设计决策

### 1. 为什么 RetryBudget 不是 hook？

Hook 的契约是「观察一轮、报告 signal」。RetryBudget 需要**在 `_decide` 内部被
同步咨询**——「这一轮的 stall/error 还剩配额吗？」。如果做成 hook，`after_round`
返回的 outcome 要回传给 `_decide`，但 `_decide` 又需要在判断同一个信号时反查
hook，构成循环。所以让 RetryBudget 是 harness 的纯成员对象。

### 2. 为什么 force_decision 只能 abort 或 rework？

Hook 应该能**强制失败**（catch 出错状态），不应该能**强制成功**——否则可以写一个
"happy path hook" 把所有 abort 改 stop，可观测性立刻完蛋。代码里
`_decide` 的优先级表只列了 abort/rework 两个枚举值。

### 3. Tripwire 和 Reviewer 的 cross-check 重不重？

不重，目标不一样：

| 检查项 | Tripwire | Reviewer cross-check |
|---|---|---|
| source_id="src_typo"（没存过） | ✅ 抓 | ❌ 抓不到（LLM 拿不到内容） |
| source 内容跟 claim 没关系 | ❌ 抓不到 | ✅ 抓 |
| 触发时机 | 每轮即时 | reviewer 阶段 |
| 成本 | 0 | 每条 claim 一次 LLM |

两者放一起：tripwire 截 structural 错误（瞬时、确定），reviewer 截 semantic
错误（晚一点、LLM 判断）。

### 4. Checkpoint 为什么不是 hook？

因为读 checkpoint 发生在第一轮**之前**（在 `run_agent` 开头），写 checkpoint 发生在
每轮**之后**，时机不对称。做成 hook 要分两个 hook 还互相依赖反而难看。直接让
`RuntimeHarness` 持有 `CheckpointRecovery` 实例。

## 面试怎么讲

**30 秒版**：

> Harness 是运行控制面，不懂业务，只管 4 件事：执行工具、维护预算、收集 hook 信号、决策。
> 失败模式被建模成 4 个具名 hook 类——熔断器、停滞检测器、幻觉触发器、checkpoint
> 恢复——每个对应一类 signal，journal 里一搜就知道这次是什么挂了。这样改策略
> 只需要写一个 hook，不用碰核心循环。

**被追问"幻觉触发器具体怎么工作"**：

> Analyst 产出 `AnalysisClaim` 时构造期已经强制 source_ids 非空。Tripwire 是在
> harness `after_round` 跑结构性校验——拿到每个 claim 的 source_ids 去
> ArtifactStore 查，查不到就发 `tripwire:dangling_source:<id>` signal 并强制
> abort。这是 O(1) 的字典查，跟 reviewer 用 LLM 做的语义 cross-check 互补：
> 一个抓引用对不上的，一个抓内容对不上的。

**被追问"和 Java 项目的对应"**：

> RoundHook 协议本质是 Servlet Filter 链；CircuitBreaker 是简化版 Resilience4j；
> Tripwire 是 Bean Validation @Valid 加运行时的引用完整性；CheckpointRecovery
> 是 Spring Batch 的 ExecutionContext。差别是 Python 没有注解处理器，所以
> 协议是 Protocol，组合在构造函数里手工拼。

## 验证（你能自己复现）

```bash
# 7 行命名类命中
grep -rn "^class CircuitBreaker\|^class StallDetector\|^class HallucinationTripwire\|^class RoundHook\|^class CheckpointRecovery\|^class RetryBudget" src/

# 老测试 0 改动
pytest tests/unit/test_runtime_harness.py tests/unit/test_reliability_harness_v1.py -q   # 18 passed

# 新测试
pytest tests/unit/harness/ -q   # 23 passed

# 全量
pytest -q   # 338 passed, 1 pre-existing fail（SPA-related, 与 harness 无关）
```

## 后续可做

- `CircuitBreaker` 加 half-open 状态（如果走 async 流程）。
- `CheckpointRecovery` 把 store 接到磁盘/SQLite，进程崩溃也能 resume。
- Hook 加可选 `on_event_appended(event)` 回调，做出 metrics 推送。
- Tripwire 把可疑 artifact 自动 mark_rejected，让 ReworkLoop 直接路由。
