// Workflow 图：4 个 agent 卡片横向排列，reviewer rework 时用红箭头连回上游。
// 故意不引 React Flow —— 这种固定布局 CSS Grid 就够。
//
// 数据来源：useEvents(runId) → summarizeAgents() → 渲染。
// 状态推导逻辑在 utils/workflow.ts，组件这里只做展示。

import { useMemo } from 'react'
import { Center, Loader, Alert, Paper, Stack, Text, Group, Badge, Box, Tooltip } from '@mantine/core'
import { useEvents } from '../api/run-detail'
import { ApiError } from '../api/client'
import type { AgentName, RunStatus } from '../api/types'
import {
  AGENT_ORDER,
  deriveVisualState,
  summarizeAgents,
  type AgentVisualState,
} from '../utils/workflow'

interface Props {
  runId: string
  runStatus: RunStatus | undefined
  active: boolean
}

// 卡片颜色：不同状态用不同色调
const STATE_STYLE: Record<AgentVisualState, { color: string; label: string }> = {
  idle: { color: 'gray', label: '未开始' },
  running: { color: 'blue', label: '运行中' },
  done: { color: 'green', label: '已完成' },
  rework: { color: 'orange', label: '待返工' },
  failed: { color: 'red', label: '失败' },
}

const AGENT_LABEL: Record<AgentName, string> = {
  collector: 'Collector',
  analyst: 'Analyst',
  writer: 'Writer',
  reviewer: 'Reviewer',
}

export default function WorkflowTab({ runId, runStatus, active }: Props) {
  // run 在跑的时候 events 也要轮询，跟 run 详情同步
  const { data: events, isLoading, error } = useEvents(runId, {
    refetchInterval: runStatus === 'running' ? 2000 : false,
  })

  const summaries = useMemo(() => summarizeAgents(events ?? []), [events])

  if (!active) return null
  if (isLoading) return <Center><Loader /></Center>
  if (error) {
    return (
      <Alert color={error instanceof ApiError && error.code === 'unauthorized' ? 'yellow' : 'red'}>
        {error.message}
      </Alert>
    )
  }

  return (
    <Stack gap="md">
      {/* 协作图：4 个卡片 + 流向箭头 */}
      <Box style={{ overflowX: 'auto' }}>
        <Group gap={0} wrap="nowrap" align="stretch" style={{ minWidth: 720 }}>
          {AGENT_ORDER.map((agent, i) => {
            const summary = summaries[agent]
            const state = deriveVisualState(summary, runStatus)
            const style = STATE_STYLE[state]
            return (
              <Group key={agent} gap={0} wrap="nowrap" align="stretch" style={{ flex: 1 }}>
                <Paper
                  withBorder
                  p="md"
                  shadow="xs"
                  style={{
                    flex: 1,
                    borderColor: `var(--mantine-color-${style.color}-5)`,
                    borderWidth: state === 'rework' ? 2 : 1,
                  }}
                >
                  <Stack gap={4}>
                    <Text fw={600}>{AGENT_LABEL[agent]}</Text>
                    <Badge color={style.color} variant="light" size="sm">
                      {style.label}
                    </Badge>
                    <Text size="xs" c="dimmed">
                      {summary.roundCount} round{summary.roundCount === 1 ? '' : 's'}
                    </Text>
                    {summary.reworkRounds.length > 0 && (
                      <Tooltip label={`在 round ${summary.reworkRounds.join(', ')} 触发了 rework`}>
                        <Text size="xs" c="orange">↻ {summary.reworkRounds.length} 次返工</Text>
                      </Tooltip>
                    )}
                  </Stack>
                </Paper>
                {i < AGENT_ORDER.length - 1 && (
                  <Box
                    style={{
                      width: 24,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--mantine-color-gray-5)',
                    }}
                  >
                    →
                  </Box>
                )}
              </Group>
            )
          })}
        </Group>

        {/* Rework 红色回流箭头：reviewer 把每个反馈路由给的 target_agent 显示一行 */}
        {summaries.reviewer.sentFeedback.length > 0 && (
          <Stack gap={4} mt="sm">
            <Text size="xs" c="dimmed">Rework 路由：</Text>
            {summaries.reviewer.sentFeedback.map((fb, idx) => (
              <Paper key={idx} withBorder p="xs" style={{ borderLeft: '3px solid var(--mantine-color-red-6)' }}>
                <Group gap="xs" wrap="nowrap">
                  <Badge color="red" variant="light" size="xs">Reviewer</Badge>
                  <Text size="xs" c="red">↺</Text>
                  <Badge color="indigo" variant="light" size="xs">
                    {AGENT_LABEL[fb.target_agent as AgentName] ?? fb.target_agent}
                  </Badge>
                  <Text size="xs" c="dimmed">·</Text>
                  <Text size="xs">{fb.issue}</Text>
                  <Text size="xs" c="dimmed" style={{ marginLeft: 'auto' }}>
                    {fb.message}
                  </Text>
                </Group>
              </Paper>
            ))}
          </Stack>
        )}
      </Box>

      {/* Round 时间线 */}
      <Paper withBorder p="md">
        <Text fw={600} mb="xs">Round 时间线</Text>
        <Stack gap={4}>
          {(events ?? []).map((ev) => (
            <Group key={ev.id} gap="xs" wrap="nowrap" style={{ fontSize: 13 }}>
              <Text size="xs" c="dimmed" style={{ width: 80, fontFamily: 'monospace' }}>
                {ev.timestamp.slice(11, 19)}
              </Text>
              <Badge color="indigo" variant="light" size="xs" style={{ width: 80 }}>
                {ev.agent}
              </Badge>
              <Text size="xs" style={{ width: 50 }}>r{ev.round}</Text>
              <Badge
                color={
                  ev.decision === 'rework' ? 'orange'
                  : ev.decision === 'abort' ? 'red'
                  : ev.decision === 'stop' ? 'green'
                  : 'blue'
                }
                variant="outline"
                size="xs"
                style={{ width: 70 }}
              >
                {ev.decision}
              </Badge>
              <Text size="xs" c="dimmed" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {ev.signals.slice(0, 3).join(', ')}{ev.signals.length > 3 ? '…' : ''}
              </Text>
            </Group>
          ))}
        </Stack>
      </Paper>
    </Stack>
  )
}
