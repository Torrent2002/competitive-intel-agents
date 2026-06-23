// 详情页用的数据 hooks：每个 hook 一个接口。
// 这一层封装让组件不用直接知道 URL、不用管 React Query 的细节。

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from './client'
import type {
  Claim,
  CreateRunRequest,
  CreateRunResponse,
  Report,
  RoundEvent,
  RunDetail,
  Source,
} from './types'

/**
 * 拉单个 run 的详情。
 * 关键：refetchInterval 让 React Query 在 status=running 时自动每 2s 刷一次。
 */
export function useRun(runId: string) {
  return useQuery<RunDetail>({
    queryKey: ['run', runId],
    queryFn: () => apiFetch<RunDetail>(`/api/runs/${encodeURIComponent(runId)}`),
    refetchInterval: (q) => (q.state.data?.status === 'running' ? 2000 : false),
    enabled: !!runId,
  })
}

export function useSources(runId: string) {
  return useQuery<Source[]>({
    queryKey: ['sources', runId],
    queryFn: async () => {
      const res = await apiFetch<{ items: Source[]; total: number }>(
        `/api/runs/${encodeURIComponent(runId)}/sources`,
      )
      return res.items
    },
    enabled: !!runId,
  })
}

export function useClaims(runId: string) {
  return useQuery<Claim[]>({
    queryKey: ['claims', runId],
    queryFn: async () => {
      const res = await apiFetch<{ items: Claim[]; total: number }>(
        `/api/runs/${encodeURIComponent(runId)}/claims`,
      )
      return res.items
    },
    enabled: !!runId,
  })
}

/** 报告可能还没生成（writer 阶段还没到 / 失败），data 为 null。 */
export function useReport(runId: string) {
  return useQuery<Report | null>({
    queryKey: ['report', runId],
    queryFn: () => apiFetch<Report | null>(`/api/runs/${encodeURIComponent(runId)}/report`),
    enabled: !!runId,
  })
}

export function useEvents(runId: string, opts?: { refetchInterval?: number | false }) {
  return useQuery<RoundEvent[]>({
    queryKey: ['events', runId],
    queryFn: async () => {
      const res = await apiFetch<{ items: RoundEvent[]; total: number }>(
        `/api/runs/${encodeURIComponent(runId)}/events`,
      )
      return res.items
    },
    enabled: !!runId,
    refetchInterval: opts?.refetchInterval ?? false,
  })
}

/**
 * 创建 run。成功后自动失效 ['runs'] 缓存让列表刷新。
 * 调用方拿到 mutate(body) 和 isPending 状态。
 */
export function useCreateRun() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: CreateRunRequest) =>
      apiFetch<CreateRunResponse>('/api/runs', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['runs'] })
    },
  })
}
