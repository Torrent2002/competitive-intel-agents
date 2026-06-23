// 应用入口。把各种「全局 Provider」包在最外层。
//
// Provider 是 React 的一个模式：外层组件提供一个「上下文」，
// 内层所有组件都能用，不用一层层 props 传。
// 这里三个 Provider 各管一摊：
//   MantineProvider —— 主题、组件库
//   Notifications —— 全局通知（创建 run 成功/失败的弹窗）
//   QueryClientProvider —— React Query 的缓存仓库

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MantineProvider, createTheme } from '@mantine/core'
import { Notifications } from '@mantine/notifications'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import '@mantine/core/styles.css'
import '@mantine/notifications/styles.css'
import './index.css'
import App from './App.tsx'

// QueryClient 是 React Query 的「缓存仓库」，整个应用共用一个实例。
const queryClient = new QueryClient()

// 主题：以后改全局颜色、字体、圆角都在这里。现在用默认值。
const theme = createTheme({
  primaryColor: 'indigo',
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MantineProvider theme={theme}>
      <Notifications position="top-right" />
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </QueryClientProvider>
    </MantineProvider>
  </StrictMode>,
)
