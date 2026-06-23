// 数据层：把「调哪个接口、怎么缓存、要不要轮询」封装成自定义 Hook。
// 页面组件只调用 useRuns()，不直接碰 fetch。
//
// React Query 会替你管：缓存、去重、loading/error 状态、后台刷新。
// 下一篇文档 03 会详细讲为什么不用 fetch+useState 自己写。

import { useQuery } from '@tanstack/react-query'
import { apiFetch } from './client'
import type { RunsListResponse, RunSummary } from './types'

/** 拉取 runs 列表。返回 React Query 的结果对象（含 data/isLoading/error）。 */
export function useRuns() {
  return useQuery<RunSummary[]>({
    // queryKey：这个请求的唯一标识，React Query 用它做缓存 key。
    // 同一个 key 的多次调用只会真正发一次请求，结果共享。
    queryKey: ['runs'],
    // queryFn：真正发请求的函数，必须返回 Promise<数据>。
    queryFn: async () => {
      const res = await apiFetch<RunsListResponse>('/api/runs?limit=50')
      return res.items
    },
  })
}
