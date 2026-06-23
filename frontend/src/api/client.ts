// 统一的 HTTP 客户端：封装 fetch，做三件事——
//   1. 自动带上 token（如果有）
//   2. 拆掉后端的 { data, error } 壳子，组件层只拿到 data
//   3. 出错时抛异常（React Query 会接住并标记为 error 状态）
//
// 这样所有页面都不用重复写「取 header、判断 envelope、抛错」这套逻辑。

import { useAuth } from '../store/auth'
import type { ApiEnvelope } from './types'

/** 后端返回 error.code 时抛的异常，带上 code 方便上层区分（比如 401 引导填 token）。 */
export class ApiError extends Error {
  code: string
  status: number
  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

/**
 * 发一个 JSON 请求，返回拆壳后的 data。
 * @param path  以 / 开头的路径，如 '/api/runs'
 * @param init  额外的 fetch 选项（method、body 等）
 */
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  // Zustand 可以在组件外用 getState() 读取当前值（不订阅更新）。
  const token = useAuth.getState().token

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...((init?.headers as Record<string, string>) ?? {}),
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  // 有 body 且不是 FormData 时，默认按 JSON 处理。
  if (init?.body && typeof init.body === 'string' && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json'
  }

  const res = await fetch(path, { ...init, headers })

  // 401 单独处理：上层会引导用户填 token。
  if (res.status === 401) {
    throw new ApiError('unauthorized', '需要填写 API token', 401)
  }

  // 尝试解析 JSON（后端所有 /api 响应都是 JSON）。
  const envelope = (await res.json()) as ApiEnvelope<T>

  if (envelope.error) {
    throw new ApiError(envelope.error.code, envelope.error.message, res.status)
  }

  // data 可能为 null（比如 report 还没生成），交给调用方处理，这里原样返回。
  return envelope.data as T
}
