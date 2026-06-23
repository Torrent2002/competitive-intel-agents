// Run 详情页。5 个 tab：Sources / Claims / Report / Feedback / Raw JSON。
// 每个 tab 只拉自己那份数据，懒加载（enabled 由 tab 激活控制）。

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
import { useRun } from '../api/run-detail'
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

  const [activeTab, setActiveTab] = useState<string | null>('workflow')

  if (isLoading) return <Center><Loader /></Center>

  if (error) return <Alert color="red" title="加载失败">{error.message}</Alert>

  if (!run) return <Alert color="yellow" title="未找到 run">run_id={runId}</Alert>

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
          <Tabs.Tab value="feedback">Feedback ({run.review_feedback.length})</Tabs.Tab>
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
          <FeedbackTab feedback={run.review_feedback} />
        </Tabs.Panel>
        <Tabs.Panel value="raw" pt="md">
          <RawJsonTab data={run} />
        </Tabs.Panel>
      </Tabs>
    </Stack>
  )
}