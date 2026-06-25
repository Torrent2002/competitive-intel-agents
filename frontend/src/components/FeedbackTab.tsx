// Feedback tab — 时间线展示 reviewer 反馈。
//
// 数据源有两个：
//   1) RunResult.review_feedback —— 最终一轮（如果 run approved，这里是空的）
//   2) journal events 中所有 reviewer round 携带的 feedback —— 包括已经被 rework 解决的历史反馈
//
// 这里用 events 作为主数据源，因为它保留了完整的 review 历史。
// 即使 run 最终 approved，前面 reviewer 提出过的反馈也能被看到 —— 这是项目
// "bounded rework" 叙事的核心证据。

import { Badge, Paper, Text, Group, Timeline, Loader, Center, Alert } from '@mantine/core'
import { useEvents } from '../api/run-detail'
import { ApiError } from '../api/client'
import type { ReviewFeedback, RunStatus } from '../api/types'

const SEVERITY_COLOR: Record<string, string> = {
  blocking: 'red',
  warning: 'yellow',
  info: 'blue',
}

interface Props {
  runId: string
  runStatus: RunStatus | undefined
  /** 最终的 RunResult.review_feedback（可能为空，如果 run approved 了） */
  finalFeedback: ReviewFeedback[]
  active: boolean
}

interface FeedbackWithContext {
  feedback: ReviewFeedback
  round: number
  timestamp: string
  isCurrent: boolean  // 是否还是"未解决"的最新反馈
}

export default function FeedbackTab({ runId, runStatus, finalFeedback, active }: Props) {
  const { data: events, isLoading, error } = useEvents(runId, {
    refetchInterval: runStatus === 'running' ? 2000 : false,
  })

  if (!active) return null
  if (isLoading) return <Center><Loader /></Center>
  if (error) {
    return (
      <Alert color={error instanceof ApiError && error.code === 'unauthorized' ? 'yellow' : 'red'}>
        {error.message}
      </Alert>
    )
  }

  // 从 events 里抽出所有 reviewer 产生过的反馈，按时间序排列。
  const allFeedback: FeedbackWithContext[] = []
  const finalFingerprints = new Set(
    finalFeedback.map((fb) => `${fb.target_agent}::${fb.issue}::${fb.message}`),
  )

  for (const ev of events ?? []) {
    if (ev.agent !== 'reviewer') continue
    for (const fb of ev.review_feedback) {
      const fp = `${fb.target_agent}::${fb.issue}::${fb.message}`
      allFeedback.push({
        feedback: fb,
        round: ev.round,
        timestamp: ev.timestamp,
        isCurrent: finalFingerprints.has(fp),
      })
    }
  }

  if (allFeedback.length === 0) {
    return (
      <Text c="dimmed">
        Reviewer 一次性通过，没有产生过任何反馈。这是最理想的情况。
      </Text>
    )
  }

  const currentCount = allFeedback.filter((f) => f.isCurrent).length
  const resolvedCount = allFeedback.length - currentCount

  return (
    <>
      <Group gap="xs" mb="md">
        {currentCount > 0 && (
          <Badge color="red" variant="light">{currentCount} 条未解决</Badge>
        )}
        {resolvedCount > 0 && (
          <Badge color="gray" variant="light">{resolvedCount} 条历史反馈（已 rework 解决）</Badge>
        )}
      </Group>

      <Timeline active={allFeedback.length - 1} bulletSize={20} lineWidth={2}>
        {allFeedback.map((item, i) => {
          const fb = item.feedback
          return (
            <Timeline.Item
              key={i}
              bullet={
                <Badge size="xs" color={SEVERITY_COLOR[fb.severity] ?? 'gray'} variant="filled" style={{ minWidth: 'auto' }}>
                  R{item.round}
                </Badge>
              }
            >
              <Paper
                withBorder
                p="sm"
                shadow="xs"
                style={{
                  // 历史反馈用淡色显示，强调"已经被处理过"
                  opacity: item.isCurrent ? 1 : 0.7,
                  borderLeft: item.isCurrent
                    ? '3px solid var(--mantine-color-red-6)'
                    : '3px solid var(--mantine-color-gray-4)',
                }}
              >
                <Group gap="xs" mb={4}>
                  <Badge variant="light" color="indigo" size="xs">
                    → {fb.target_agent}
                  </Badge>
                  <Badge variant="outline" color={SEVERITY_COLOR[fb.severity] ?? 'gray'} size="xs">
                    {fb.severity}
                  </Badge>
                  <Text size="xs" c="dimmed">{fb.issue}</Text>
                  {!item.isCurrent && (
                    <Badge variant="light" color="green" size="xs">已解决</Badge>
                  )}
                  <Text size="xs" c="dimmed" style={{ marginLeft: 'auto' }}>
                    {item.timestamp.slice(11, 19)}
                  </Text>
                </Group>
                <Text size="sm">{fb.message}</Text>
                {fb.required_action && (
                  <Text size="xs" mt={4} c="blue">
                    Action: {fb.required_action}
                  </Text>
                )}
              </Paper>
            </Timeline.Item>
          )
        })}
      </Timeline>
    </>
  )
}