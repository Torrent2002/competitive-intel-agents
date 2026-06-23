// 应用根：现在只负责定义路由表 + 顶栏壳子。
// 实际页面在 routes/ 目录下。

import { AppShell, Group, Title, Anchor, Container } from '@mantine/core'
import { Link, Route, Routes } from 'react-router-dom'
import { TokenInput } from './components/TokenInput'
import RunsListPage from './routes/RunsListPage'
import RunDetailPage from './routes/RunDetailPage'
import NewRunPage from './routes/NewRunPage'
import NotFoundPage from './routes/NotFoundPage'

export default function App() {
  return (
    <AppShell header={{ height: 56 }} padding="md">
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between">
          <Group>
            <Anchor component={Link} to="/" underline="never" c="inherit">
              <Title order={4}>Competitive Intel</Title>
            </Anchor>
            <Anchor component={Link} to="/new" size="sm" c="dimmed">
              + New Run
            </Anchor>
          </Group>
          <TokenInput />
        </Group>
      </AppShell.Header>
      <AppShell.Main>
        <Container size="lg">
          <Routes>
            <Route path="/" element={<RunsListPage />} />
            <Route path="/new" element={<NewRunPage />} />
            <Route path="/runs/:runId" element={<RunDetailPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Container>
      </AppShell.Main>
    </AppShell>
  )
}
