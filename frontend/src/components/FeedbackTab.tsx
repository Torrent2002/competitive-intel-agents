// Feedback tab — 时间线展示 reviewer 反馈。每条标 severity 和 target_agent。

import { Badge, Paper, Text, Group, Timeline } from '@mantine/core'
import type { ReviewFeedback } from '../api/types'

const SEVERITY_COLOR: Record<string, string> = {
  blocking: 'red',
  warning: 'yellow',
  info: 'blue',
}

interface Props {
  feedback: ReviewFeedback[]
}

export default function FeedbackTab({ feedback }: Props) {
  if (feedback.length === 0) {
    return <Text c="dimmed">无反馈（run 还没跑完 reviewer 阶段，或 reviewer 通过了）。</Text>
  }

  return (
    <Timeline active={feedback.length - 1} bulletSize={24} lineWidth={2}>
      {feedback.map((fb, i) => (
        <Timeline.Item
          key={i}
          bullet={
            <Badge size="xs" color={SEVERITY_COLOR[fb.severity] ?? 'gray'}>
              {fb.severity}
            </Badge>
          }
        >
          <Paper withBorder p="sm" shadow="xs">
            <Group gap="xs" mb={4}>
              <Badge variant="light" color="indigo" size="xs">
                → {fb.target_agent}
              </Badge>
              <Text size="xs" c="dimmed">{fb.issue}</Text>
            </Group>
            <Text size="sm">{fb.message}</Text>
            {fb.required_action && (
              <Text size="xs" mt={4} c="blue">
                Action: {fb.required_action}
              </Text>
            )}
          </Paper>
        </Timeline.Item>
      ))}
    </Timeline>
  )
}