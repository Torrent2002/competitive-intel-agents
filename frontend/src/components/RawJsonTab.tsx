// Raw JSON tab — 把完整数据 dump 成可复制 JSON，给 debug 用。
//
// 用原生 <pre> 而不是 Mantine <Code block>，因为 Code 组件不可靠地保留
// JSON.stringify 产生的换行（v9 的样式默认会折叠空白）。

interface Props {
  data: unknown
}

export default function RawJsonTab({ data }: Props) {
  return (
    <pre
      style={{
        maxHeight: '70vh',
        overflow: 'auto',
        padding: 12,
        background: 'var(--mantine-color-gray-0)',
        border: '1px solid var(--mantine-color-gray-3)',
        borderRadius: 4,
        fontSize: 12,
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
      }}
    >
      {JSON.stringify(data, null, 2)}
    </pre>
  )
}