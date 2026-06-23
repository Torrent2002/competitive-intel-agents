// Raw JSON tab — 把完整数据 dump 成可复制 JSON，给 debug 用。

import { Code } from '@mantine/core'

interface Props {
  data: unknown
}

export default function RawJsonTab({ data }: Props) {
  return (
    <Code block style={{ maxHeight: '70vh', overflow: 'auto' }}>
      {JSON.stringify(data, null, 2)}
    </Code>
  )
}