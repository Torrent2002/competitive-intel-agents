// 从 RoundEvent[] 推导出每个 agent 的状态摘要。
// 纯函数，方便单测，组件层只调一次。

import type { AgentName, AgentSummary, RoundEvent, RunStatus } from '../api/types'

const AGENT_ORDER: AgentName[] = ['collector', 'analyst', 'writer', 'reviewer']

/** 按 agent 聚合 events，给 workflow map 用。 */
export function summarizeAgents(events: RoundEvent[]): Record<AgentName, AgentSummary> {
  const empty = (name: AgentName): AgentSummary => ({
    name,
    roundCount: 0,
    lastDecision: null,
    reworkRounds: [],
    events: [],
    hasPendingRework: false,
    sentFeedback: [],
    receivedFeedback: [],
  })

  const result: Record<AgentName, AgentSummary> = {
    collector: empty('collector'),
    analyst: empty('analyst'),
    writer: empty('writer'),
    reviewer: empty('reviewer'),
  }

  // 一次遍历填充。事件已经按时间序，最后一个 event 决定 lastDecision。
  for (const ev of events) {
    if (!result[ev.agent]) continue
    const s = result[ev.agent]
    s.roundCount += 1
    s.events.push(ev)
    s.lastDecision = ev.decision
    if (ev.decision === 'rework') {
      s.reworkRounds.push(ev.round)
    }
    // reviewer 在 rework 时会带上 review_feedback，标记 target_agent
    for (const fb of ev.review_feedback) {
      s.sentFeedback.push(fb)
      const target = result[fb.target_agent as AgentName]
      if (target) target.receivedFeedback.push(fb)
    }
  }

  // pending rework：reviewer 最新一条 decision 是 rework，但下游还没重新启动
  // 这里简化处理：检查最后一条 reviewer event
  const reviewerEvents = result.reviewer.events
  if (reviewerEvents.length > 0) {
    const last = reviewerEvents[reviewerEvents.length - 1]
    if (last.decision === 'rework') {
      // 找出下游 agent 在这条 event 之后有没有新 round
      const lastTs = last.timestamp
      for (const fb of last.review_feedback) {
        const target = result[fb.target_agent as AgentName]
        if (!target) continue
        const hasNewRound = target.events.some((e) => e.timestamp > lastTs)
        if (!hasNewRound) target.hasPendingRework = true
      }
    }
  }

  return result
}

/** Agent 卡片显示用的状态。 */
export type AgentVisualState = 'idle' | 'running' | 'done' | 'rework' | 'failed'

export function deriveVisualState(
  summary: AgentSummary,
  runStatus: RunStatus | undefined,
): AgentVisualState {
  if (summary.roundCount === 0) {
    return runStatus === 'running' ? 'idle' : 'idle'
  }
  if (summary.hasPendingRework) return 'rework'
  if (runStatus === 'running' && summary.lastDecision === 'continue') return 'running'
  if (summary.lastDecision === 'abort') return 'failed'
  return 'done'
}

export { AGENT_ORDER }
