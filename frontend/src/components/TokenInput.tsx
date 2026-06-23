// 顶栏 token 输入：点击触发 Popover，里面是一个输入框。
// 后端可选 Bearer 认证，没设环境变量时这个输入就当摆设。

import { useState } from 'react'
import { Popover, ActionIcon, Stack, TextInput, Button, Group, Badge } from '@mantine/core'
import { useAuth } from '../store/auth'

export function TokenInput() {
  const { token, setToken, clearToken } = useAuth()
  const [opened, setOpened] = useState(false)
  const [draft, setDraft] = useState(token)

  function save() {
    setToken(draft.trim())
    setOpened(false)
  }

  return (
    <Popover opened={opened} onChange={setOpened} position="bottom-end" width={280}>
      <Popover.Target>
        <Group gap={6} style={{ cursor: 'pointer' }} onClick={() => setOpened((o) => !o)}>
          <Badge color={token ? 'green' : 'gray'} variant="light" size="sm">
            {token ? 'token set' : 'no token'}
          </Badge>
          <ActionIcon variant="subtle" aria-label="API token">
            🔑
          </ActionIcon>
        </Group>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="xs">
          <TextInput
            placeholder="paste API token"
            value={draft}
            onChange={(e) => setDraft(e.currentTarget.value)}
            type="password"
          />
          <Group justify="space-between">
            <Button size="xs" variant="subtle" color="red" onClick={() => { clearToken(); setDraft(''); setOpened(false) }}>
              清空
            </Button>
            <Button size="xs" onClick={save}>保存</Button>
          </Group>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  )
}
