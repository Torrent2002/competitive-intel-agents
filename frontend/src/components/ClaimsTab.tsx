// Claims tab — 表格展示分析 claim，accurate 列标色（cross-check 结果）。

import { Table, Badge, Loader, Center, Alert, Text } from '@mantine/core'
import { useClaims } from '../api/run-detail'
import { ApiError } from '../api/client'

const CONFIDENCE_COLOR: Record<string, string> = { high: 'green', medium: 'yellow', low: 'red' }
const ACCURACY_COLOR: Record<string, string> = { verified: 'green', unverified: 'orange', contested: 'red' }

interface Props {
  runId: string
  active: boolean
}

export default function ClaimsTab({ runId, active }: Props) {
  const { data: claims, isLoading, error } = useClaims(runId)

  if (!active) return null
  if (isLoading) return <Center><Loader /></Center>
  if (error) {
    return (
      <Alert color={error instanceof ApiError && error.code === 'unauthorized' ? 'yellow' : 'red'}>
        {error.message}
      </Alert>
    )
  }
  if (!claims?.length) return <Text c="dimmed">暂无 claim 数据。</Text>

  return (
    <Table striped highlightOnHover>
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Claim</Table.Th>
          <Table.Th>置信度</Table.Th>
          <Table.Th>准确性</Table.Th>
          <Table.Th>source_ids</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {claims.map((c) => (
          <Table.Tr key={c.id}>
            <Table.Td style={{ fontFamily: 'monospace', fontSize: 12 }}>{c.text}</Table.Td>
            <Table.Td>
              <Badge
                variant="light"
                color={CONFIDENCE_COLOR[c.confidence] ?? 'gray'}
              >
                {c.confidence}
              </Badge>
            </Table.Td>
            <Table.Td>
              {c.accuracy ? (
                <Badge
                  variant="light"
                  color={ACCURACY_COLOR[c.accuracy] ?? 'gray'}
                >
                  {c.accuracy}
                </Badge>
              ) : (
                <Text size="xs" c="dimmed">-</Text>
              )}
            </Table.Td>
            <Table.Td style={{ fontFamily: 'monospace', fontSize: 11 }}>
              {c.source_ids.join(', ')}
            </Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  )
}