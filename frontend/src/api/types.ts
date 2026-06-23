// 前后端契约：把后端 Python 的数据结构翻成 TypeScript 类型。
// 对应后端 src/competitive_intel_agents/web/api.py 里返回的 JSON。
//
// 为什么手写而不自动生成：这个项目接口就十来个，手写一份清楚明了，
// 而且面试时能讲「我刻意保持前后端类型对齐」。
// 字段一定要和后端返回的 JSON key 完全一致（大小写敏感）。

/** 后端统一的响应壳子。所有 /api/* 都套这一层。 */
export interface ApiEnvelope<T> {
  data: T | null
  error: { code: string; message: string } | null
}

/**
 * 运行状态。对应后端 RunResult.status 的全部取值。
 * 这一组是从后端 orchestrator / rework / web 代码里枚举出来的，
 * 改后端状态机时记得同步这里（这是前后端契约对齐的关键点）。
 */
export type RunStatus =
  | 'running'
  | 'approved'
  | 'approved_with_caveats'
  | 'needs_more_evidence'
  | 'needs_rework'
  | 'rework_failed'
  | 'max_rework_attempts_exceeded'
  | 'max_attempts_exceeded'
  | 'aborted'
  | 'error'

/** 列表里每条 run 的精简信息（GET /api/runs 的 item）。 */
export interface RunSummary {
  run_id: string
  status: RunStatus
  report_id: string | null
  review_feedback_count: number
  caveats_count: number
  error: string | null
}

/** GET /api/runs 的完整返回。 */
export interface RunsListResponse {
  items: RunSummary[]
  total: number
  limit: number
  offset: number
}

/** 创建 run 的请求体（POST /api/runs）。 */
export interface CreateRunRequest {
  company: string
  market?: string | null
  competitors: string[]
  questions: string[]
  real_web?: boolean
  real_model?: boolean
}

/** POST /api/runs 的响应。 */
export interface CreateRunResponse {
  run_id: string
  status: RunStatus
}

/** 一条 reviewer 反馈。 */
export interface ReviewFeedback {
  blocking: boolean
  dimension: string | null
  entity: string | null
  issue: string
  message: string
  question: string | null
  required_action: string | null
  severity: 'blocking' | 'warning' | 'info'
  target_agent: 'collector' | 'analyst' | 'writer' | string
  target_artifact_id: string | null
}

/** 一条 caveat（approved_with_caveats 时附带的保留意见）。 */
export interface Caveat {
  dimension: string | null
  entity: string | null
  message: string
  severity: string
}

/** GET /api/runs/{id} 的完整返回。 */
export interface RunDetail {
  run_id: string
  status: RunStatus
  report_id: string | null
  review_feedback: ReviewFeedback[]
  caveats: Caveat[]
  error: string | null
}

/** Source artifact —— 一条来源证据。 */
export interface Source {
  id: string
  url: string
  title: string
  snippet: string
  source_type: string
  retrieved_at: string
  metadata: Record<string, unknown>
}

/** Claim artifact —— 一条带 source 支撑的判断。 */
export interface Claim {
  id: string
  text: string
  confidence: 'high' | 'medium' | 'low' | string
  /** 由 cross-check 模块写入。verified=有证据；unverified=找不到证据 */
  accuracy: 'verified' | 'unverified' | 'contested' | string | null
  reasoning: string
  source_ids: string[]
  version: number
}

/** Report —— 写手输出的报告草稿。 */
export interface Report {
  id: string
  run_id: string
  version: number
  status: string
  sections: Record<string, string>  // section 名 → markdown 文本
  claim_ids: string[]
  source_ids: string[]
}

// ---------- journal / workflow ----------

/** Agent 名字，和后端 AgentName 对齐。 */
export type AgentName = 'collector' | 'analyst' | 'writer' | 'reviewer'

/** Harness 的 round 决策，后端 HarnessDecision。 */
export type HarnessDecision = 'continue' | 'stop' | 'retry' | 'rework' | 'abort'

/** journal 中的一条 round event。 */
export interface RoundEvent {
  id: string
  agent: AgentName
  round: number
  decision: HarnessDecision
  tool_calls: { name: string; args?: Record<string, unknown> }[]
  output_artifact_ids: string[]
  signals: string[]
  review_feedback: ReviewFeedback[]
  timestamp: string
}

/** 由 events 推导出来的单个 agent 的摘要。 */
export interface AgentSummary {
  name: AgentName
  /** 总 round 数 */
  roundCount: number
  /** 最后的 decision */
  lastDecision: HarnessDecision | null
  /** 最后决策是 rework 的 round 序号列表 */
  reworkRounds: number[]
  /** 最后这个 agent 的 events */
  events: RoundEvent[]
  /** 是否有 pending rework（最新 event 的 decision 是 rework） */
  hasPendingRework: boolean
  /** 这个 agent 产生的 review feedback 列表（发给别人的） */
  sentFeedback: ReviewFeedback[]
  /** 这个 agent 收到的 review feedback（别人发给它的） */
  receivedFeedback: ReviewFeedback[]
}
