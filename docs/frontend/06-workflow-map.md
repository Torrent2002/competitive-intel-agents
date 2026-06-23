# 学习文档 06：Workflow 协作图

> 这一篇讲整套前端最有故事价值的页面：把后端 4 个 agent 的协作流程**可视化**，
> 让 reviewer rework 路由能被"看见"，而不是只能在 raw JSON 里读。

## 一句话讲做了什么

新加一个 **`/api/runs/{id}/events`** 端点（暴露 journal events），
前端用一个**纯函数**把 events 派生成 `AgentSummary`，再用 CSS Grid 画 4 个卡片 + 红色返工箭头。

## Java 类比

| 前端 | Java/Spring 类比 |
|---|---|
| `RoundEvent[]` | `List<RoundEventEntity>` 从 `EventRepository.findByRunId(id)` 拿到 |
| `summarizeAgents(events)` | Service 层的 `groupBy(agent)` + `reduce` 聚合，返回一个 DTO 给 view |
| `deriveVisualState(summary, runStatus)` | 一段查表 + if-else 的 ViewModelMapper |
| `useMemo(() => summarizeAgents(events), [events])` | Spring `@Cacheable` 在同样输入下复用结果 |

## 为什么不用 React Flow 这种图库

写过的人都知道 React Flow / D3 这类 graph 库的入门成本很高，而我们的图**布局是固定的**：4 个 agent 横向排列，rework 是单一回流方向。

CSS Grid + 几行 flex 就够。少一个依赖，bundle 也小。等以后真要画动态 DAG（比如 agent 数量可变、edges 动态生成）再上 React Flow。

## 数据流

```
后端：journal SQLite 表（append-only）
   ↓ list_run_events(run_id)
后端：GET /api/runs/{id}/events  → JSON 数组
   ↓ useEvents (React Query)
前端：events: RoundEvent[]
   ↓ summarizeAgents()  纯函数
前端：Record<AgentName, AgentSummary>
   ↓ deriveVisualState() + 渲染
浏览器：4 个卡片 + 返工标记 + 时间线
```

**关键**：渲染逻辑全是纯函数。同一份 events 永远画出同样的图。**面试时可以讲：这种"事件溯源 + 纯函数派生 view state"的模式跟 Redux / event-sourcing 一脉相承**。

## 后端改动（10 行）

`src/competitive_intel_agents/web/api.py` 加一个 route 和一个 handler：

```python
def _handle_run_subroute(...):
    if sub == "events":
        _write_events(handler, workspace, run_id)
        return

def _write_events(handler, workspace, run_id):
    if workspace.get_run_result(run_id) is None:
        raise _ApiError(404, "not_found", ...)
    events = workspace.journal.list_run_events(run_id)
    payload = {"items": [event_to_dict(e) for e in events], "total": len(events)}
    _write_json(handler, 200, {"data": payload, "error": None})
```

backend 测试还都过：`pytest tests/unit/test_web_api.py` 20/20 绿。

## 前端核心代码（拆 3 块看）

### 1. 派生函数（纯函数，可单测）

`frontend/src/utils/workflow.ts`：

```ts
export function summarizeAgents(events: RoundEvent[]): Record<AgentName, AgentSummary> {
  // 一次遍历，按 agent 聚合：
  //   - roundCount, lastDecision, reworkRounds
  //   - reviewer 发出的 feedback → 写到 sender 的 sentFeedback
  //   - 同时按 target_agent 写到 receiver 的 receivedFeedback
  //   - 最后再扫一遍 reviewer 的 last event，判断下游有没有"pending rework"
  ...
}

export function deriveVisualState(summary, runStatus): 'idle' | 'running' | 'done' | 'rework' | 'failed' {
  if (summary.roundCount === 0) return 'idle'
  if (summary.hasPendingRework) return 'rework'
  if (runStatus === 'running' && summary.lastDecision === 'continue') return 'running'
  if (summary.lastDecision === 'abort') return 'failed'
  return 'done'
}
```

**写组件时永远不要在 JSX 里塞业务逻辑**——抽成纯函数，组件只负责拿结果画。

### 2. 组件用 `useMemo` 缓存派生结果

```tsx
const summaries = useMemo(() => summarizeAgents(events ?? []), [events])
```

`useMemo` = 「`events` 没变就别重算」。等同于 Spring `@Cacheable(key="#events")`。

如果不用 useMemo，每次组件 re-render（比如切 tab / hover）都会重跑 `summarizeAgents`。
我们这量级（17 条 event）不用也行，但写成 useMemo 是好习惯。

### 3. 渲染（CSS Grid + Mantine）

四张卡片用 `<Group wrap="nowrap">` 横排，中间用 `→` 字符当分隔。

```tsx
<Group gap={0} wrap="nowrap" align="stretch" style={{ minWidth: 720 }}>
  {AGENT_ORDER.map((agent, i) => (
    <Group key={agent} wrap="nowrap" style={{ flex: 1 }}>
      <Paper withBorder p="md" style={{ borderColor: `var(--mantine-color-${color}-5)` }}>
        ... 卡片内容 ...
      </Paper>
      {i < 3 && <Box>→</Box>}
    </Group>
  ))}
</Group>
```

Mantine 的颜色变量直接用 CSS 自定义属性，不用预先建 styles 对象。

### 4. Rework 红色路由

不用画 SVG 弯箭头（复杂且不优雅），改成下方一行行 `Reviewer ↺ Collector | issue: missing_source` 的红条目。
**视觉上比箭头更可读**——而且每条 feedback 都是单独一行，多次 rework 自然铺开。

```tsx
{summaries.reviewer.sentFeedback.map((fb, i) => (
  <Paper key={i} style={{ borderLeft: '3px solid var(--mantine-color-red-6)' }}>
    Reviewer ↺ {fb.target_agent} · {fb.issue} · {fb.message}
  </Paper>
))}
```

### 5. 轮询同步

run 还在跑时 events 数量会增长。给 useEvents 加条件轮询：

```ts
useEvents(runId, {
  refetchInterval: runStatus === 'running' ? 2000 : false,
})
```

跟 `useRun` 同样的节奏（2s），但只在 status=running 时拉。stop 之后停。

## 这一页能讲的故事

面试场景里这一页是"项目卖点的视觉锚点"。你可以说：

> "右上这条橙色返工箭头是项目的核心叙事——
> Reviewer 拒绝时不是整套重跑，而是把反馈**精准路由到 Collector**，
> Collector 把缺失的证据补回来（看时间线里有两轮 `targeted_rework_plan` 信号），
> 下游 Analyst / Writer 才会再跑一遍。
> 这个'bounded rework'是项目区别于普通 multi-agent demo 的设计。"

——这是技术叙事最值钱的部分。

## 下一篇

[07 构建与部署](07-build-deploy.md)（里程碑 4 时写）：multi-stage Dockerfile 把 SPA 打进 Python image，history fallback 怎么配。
