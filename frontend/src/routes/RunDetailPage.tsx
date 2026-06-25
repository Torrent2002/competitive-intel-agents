// Run 详情页。每个 tab 只拉自己那份数据，懒加载（enabled 由 tab 激活控制）。

import { useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  Title,
  Text,
  Badge,
  Loader,
  Center,
  Alert,
  Group,
  Tabs,
  Stack,
} from '@mantine/core'
import { useRun, useEvents } from '../api/run-detail'
import { statusColor } from '../utils/status'
import SourcesTab from '../components/SourcesTab'
import ClaimsTab from '../components/ClaimsTab'
import ReportTab from '../components/ReportTab'
import FeedbackTab from '../components/FeedbackTab'
import RawJsonTab from '../components/RawJsonTab'
import WorkflowTab from '../components/WorkflowTab'

export default function RunDetailPage() {
  const { runId } = useParams<{ runId: string }>()
  const { data: run, isLoading, error } = useRun(runId ?? '')
  // 拉 events 是为了在 tab 标签上显示全量反馈计数（包括 reviewer 历史已解决的）。
  // 这里不传 refetchInterval —— 各个 tab 自己决定要不要轮询。这一份只是用来算总数，
  // 缓存命中即可。
  const { data: events } = useEvents(runId ?? '', { refetchInterval: false })

  const [activeTab, setActiveTab] = useState<string | null>('workflow')

  if (isLoading) return <Center><Loader /></Center>

  if (error) return <Alert color="red" title="加载失败">{error.message}</Alert>

  if (!run) return <Alert color="yellow" title="未找到 run">run_id={runId}</Alert>

  // Feedback tab 标题上的数字包含所有 reviewer 历史反馈（含已 rework 解决的），
  // 这样 reviewer 真正发挥作用过的 run 不会看上去像"零反馈"。
  const totalFeedbackCount = (events ?? [])
    .filter((e) => e.agent === 'reviewer')
    .reduce((sum, e) => sum + e.review_feedback.length, 0)

  return (
    <Stack>
      <Group justify="space-between">
        <div>
          <Title order={3}>Run: {run.run_id}</Title>
          <Group gap="xs">
            <Badge color={statusColor(run.status)} variant="light">{run.status}</Badge>
            {run.report_id && (
              <Text size="sm" c="dimmed">report: {run.report_id}</Text>
            )}
          </Group>
        </div>
      </Group>

      {/* 跑完但失败时显示 error */}
      {run.error && (
        <Alert color="orange" title="错误信息">{run.error}</Alert>
      )}

      <Tabs value={activeTab} onChange={setActiveTab}>
        <Tabs.List>
          <Tabs.Tab value="workflow">Workflow</Tabs.Tab>
          <Tabs.Tab value="sources">Sources</Tabs.Tab>
          <Tabs.Tab value="claims">Claims</Tabs.Tab>
          <Tabs.Tab value="report">Report</Tabs.Tab>
          <Tabs.Tab value="feedback">Feedback ({totalFeedbackCount})</Tabs.Tab>
          <Tabs.Tab value="raw">Raw JSON</Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="workflow" pt="md">
          <WorkflowTab runId={runId!} runStatus={run.status} active={activeTab === 'workflow'} />
        </Tabs.Panel>
        <Tabs.Panel value="sources" pt="md">
          <SourcesTab runId={runId!} active={activeTab === 'sources'} />
        </Tabs.Panel>
        <Tabs.Panel value="claims" pt="md">
          <ClaimsTab runId={runId!} active={activeTab === 'claims'} />
        </Tabs.Panel>
        <Tabs.Panel value="report" pt="md">
          <ReportTab runId={runId!} active={activeTab === 'report'} />
        </Tabs.Panel>
        <Tabs.Panel value="feedback" pt="md">
          <FeedbackTab
            runId={runId!}
            runStatus={run.status}
            finalFeedback={run.review_feedback}
            active={activeTab === 'feedback'}
          />
        </Tabs.Panel>
        <Tabs.Panel value="raw" pt="md">
          <RawJsonTab data={{ run, events: events ?? [] }} />
        </Tabs.Panel>
      </Tabs>
    </Stack>
  )
}