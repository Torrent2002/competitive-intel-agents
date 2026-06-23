// Report tab — 渲染报告的各 section 为 markdown。
// 如果报告还没生成，显示提示文字。

import { Loader, Center, Alert, Text, Stack, Paper, Title } from '@mantine/core'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useReport } from '../api/run-detail'
import { ApiError } from '../api/client'

interface Props {
  runId: string
  active: boolean
}

export default function ReportTab({ runId, active }: Props) {
  const { data: report, isLoading, error } = useReport(runId)

  if (!active) return null
  if (isLoading) return <Center><Loader /></Center>
  if (error) {
    return (
      <Alert color={error instanceof ApiError && error.code === 'unauthorized' ? 'yellow' : 'red'}>
        {error.message}
      </Alert>
    )
  }
  if (!report) {
    return <Text c="dimmed">报告尚未生成（writer 阶段还没完成，或 run 提前终止）。</Text>
  }

  return (
    <Stack>
      {Object.entries(report.sections).map(([section, content]) => (
        <Paper key={section} withBorder p="md" shadow="xs">
          <Title order={4}>{section}</Title>
          {/* react-markdown 渲染后端返回的 markdown 文本 */}
          <Markdown remarkPlugins={[remarkGfm]}>
            {content}
          </Markdown>
        </Paper>
      ))}
    </Stack>
  )
}