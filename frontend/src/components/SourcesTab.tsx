// Sources tab — 表格展示收集到的来源，点展开行看 snippet。

import { Table, Badge, Loader, Center, Alert, Text, Collapse } from '@mantine/core'
import { useState } from 'react'
import { useSources } from '../api/run-detail'
import { ApiError } from '../api/client'

interface Props {
  runId: string
  active: boolean // 只在 tab 激活时才真正发请求
}

export default function SourcesTab({ runId, active }: Props) {
  const { data: sources, isLoading, error } = useSources(runId)
  const [expandedId, setExpandedId] = useState<string | null>(null)

  if (!active) return null
  if (isLoading) return <Center><Loader /></Center>
  if (error) {
    return (
      <Alert color={error instanceof ApiError && error.code === 'unauthorized' ? 'yellow' : 'red'}>
        {error.message}
      </Alert>
    )
  }
  if (!sources?.length) return <Text c="dimmed">暂无来源数据。</Text>

  return (
    <Table striped highlightOnHover>
      <Table.Thead>
        <Table.Tr>
          <Table.Th>ID</Table.Th>
          <Table.Th>Title</Table.Th>
          <Table.Th>Type</Table.Th>
          <Table.Th>Quality</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {sources.map((s) => (
          <>
            <Table.Tr
              key={s.id}
              style={{ cursor: 'pointer' }}
              onClick={() => setExpandedId(expandedId === s.id ? null : s.id)}
            >
              <Table.Td style={{ fontFamily: 'monospace', fontSize: 12 }}>{s.id}</Table.Td>
              <Table.Td>{s.title}</Table.Td>
              <Table.Td>{s.source_type}</Table.Td>
              <Table.Td>
                {/* 注意 TypeScript 结构：metadata 是 Record<string, unknown>，需要类型断言 */}
                <Badge
                  variant="light"
                  color={
                    (s.metadata as Record<string, string>)?.extract_quality === 'full' ? 'green' : 'yellow'
                  }
                >
                  {(s.metadata as Record<string, string>)?.extract_quality ?? 'unknown'}
                </Badge>
              </Table.Td>
            </Table.Tr>
            <tr key={`${s.id}-detail`}>
              <td colSpan={4}>
                <Collapse expanded={expandedId === s.id}>
                  <Text size="sm" style={{ whiteSpace: 'pre-wrap', padding: 8 }}>
                    {s.snippet}
                  </Text>
                  {s.url && (
                    <Text size="xs" c="dimmed" px={8} pb={4}>
                      <a href={s.url} target="_blank" rel="noopener noreferrer">{s.url}</a>
                    </Text>
                  )}
                </Collapse>
              </td>
            </tr>
          </>
        ))}
      </Table.Tbody>
    </Table>
  )
}