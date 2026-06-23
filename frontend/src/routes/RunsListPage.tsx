// Runs 列表页。从原来的 App.tsx 搬过来，加了：
//   - 点击行跳到详情页（useNavigate）
//   - "新建 run" 按钮
//   - 401 引导

import {
  Title,
  Text,
  Table,
  Badge,
  Loader,
  Center,
  Alert,
  Group,
  Button,
} from '@mantine/core'
import { Link, useNavigate } from 'react-router-dom'
import { useRuns } from '../api/runs'
import { ApiError } from '../api/client'
import { statusColor } from '../utils/status'

export default function RunsListPage() {
  const { data: runs, isLoading, error } = useRuns()
  const navigate = useNavigate()

  return (
    <>
      <Group justify="space-between" mb="md">
        <div>
          <Title order={2}>Runs</Title>
          <Text c="dimmed" size="sm">证据优先的竞品分析工作流</Text>
        </div>
        <Button component={Link} to="/new">+ New Run</Button>
      </Group>

      {isLoading && <Center><Loader /></Center>}

      {error && (
        <Alert color={error instanceof ApiError && error.code === 'unauthorized' ? 'yellow' : 'red'} title="加载失败">
          {error.message}
          {error instanceof ApiError && error.code === 'unauthorized' && (
            <Text size="sm" mt="xs">右上角点 🔑 填入 API token 后会自动重试。</Text>
          )}
        </Alert>
      )}

      {runs && runs.length === 0 && (
        <Text c="dimmed">还没有任何 run。点右上角 + New Run 创建第一个。</Text>
      )}

      {runs && runs.length > 0 && (
        <Table striped highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Run ID</Table.Th>
              <Table.Th>状态</Table.Th>
              <Table.Th>反馈</Table.Th>
              <Table.Th>保留意见</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {runs.map((run) => (
              <Table.Tr
                key={run.run_id}
                style={{ cursor: 'pointer' }}
                onClick={() => navigate(`/runs/${encodeURIComponent(run.run_id)}`)}
              >
                <Table.Td style={{ fontFamily: 'monospace' }}>{run.run_id}</Table.Td>
                <Table.Td>
                  <Badge color={statusColor(run.status)} variant="light">
                    {run.status}
                  </Badge>
                </Table.Td>
                <Table.Td>{run.review_feedback_count}</Table.Td>
                <Table.Td>{run.caveats_count}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
    </>
  )
}
