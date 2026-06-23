// 客户端状态：只存 API token 一个东西。
// 用 Zustand（比 Redux 简单得多，比 React Context 少一层样板代码）。
//
// token 来源：后端用环境变量 CIA_API_TOKEN 控制。
//   - 没设 → 后端不要 token，这里存空字符串就行
//   - 设了 → 每个 /api 请求要带 Authorization: Bearer <token>
// 用户在界面上填一次，存 localStorage，刷新页面不丢。

import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface AuthState {
  token: string
  setToken: (token: string) => void
  clearToken: () => void
}

export const useAuth = create<AuthState>()(
  // persist 中间件：自动把 token 同步到 localStorage，刷新不丢。
  persist(
    (set) => ({
      token: '',
      setToken: (token) => set({ token }),
      clearToken: () => set({ token: '' }),
    }),
    { name: 'cia-auth' }, // localStorage 里的 key
  ),
)
