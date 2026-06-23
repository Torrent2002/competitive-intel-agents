# 学习文档 03：数据层 —— TanStack Query

> 这一篇讲我们 `src/api/` 目录下那三个文件为什么这么写，
> 以及「为什么不自己用 fetch + useState + useEffect 拉数据」。

读完你能回答：
- 为什么前端要专门一个库管「服务端数据」？
- `useQuery` 的 `queryKey` 和 `queryFn` 各是什么？
- loading / error / data 三个状态怎么来的？
- 什么叫「轮询」，怎么用 React Query 实现「run 还在跑就每 2 秒刷一次」？

---

## 1. 先看一个反面教材：自己用 useEffect 拉数据

如果不用 React Query，拉一个 runs 列表大概要这样写：

```tsx
function RunsList() {
  const [runs, setRuns] = useState<RunSummary[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setIsLoading(true)
    fetch('/api/runs')
      .then((res) => res.json())
      .then((envelope) => {
        if (cancelled) return
        setRuns(envelope.data.items)
        setIsLoading(false)
      })
      .catch((err) => {
        if (cancelled) return
        setError(err.message)
        setIsLoading(false)
      })
    return () => { cancelled = true }   // 防止组件卸载后还 setState
  }, [])   // 空数组 = 只在挂载时跑一次

  // ...还要写 loading、error、正常三种渲染
}
```

这还只是**一个请求**。它已经有这些坑：

1. **没缓存**。组件卸载再挂载（比如切 tab），重新请求一次。
2. **没去重**。同一秒里两个组件都要 runs，发两个请求。
3. **竞态条件**。快速切页面，旧请求晚回来会覆盖新数据（所以那个 `cancelled` flag）。
4. **没法轮询**。要 2 秒刷一次得自己写 `setInterval` + 清理，又一层复杂度。
5. **样板代码**。每个请求都重复写 loading/error/cancel 这套。

**React Query 就是来解决这些的。** 它把「服务端数据」当成一类一等公民来管理。

---

## 2. React Query 的核心心智模型

React Query 的世界观：

> 数据分两类。**客户端状态**（UI 开关、表单输入、token）用 `useState`/Zustand。
> **服务端状态**（从后端拉来的、随时可能变的）用 React Query。

服务端数据跟客户端数据本质不同：
- 它是**异步**的（要等网络）
- 它可能被**多处共享**（列表页和详情页都要 runs）
- 它会**过期**（后端数据变了，前端缓存就旧了）
- 它需要**重新拉取**（轮询、手动刷新、窗口聚焦时刷新）

React Query 替你管这一切。你只管声明「我要 runs，去这里拿」，它管缓存、去重、loading/error、轮询、重试、过期刷新。

---

## 3. 拆我们的代码

### `src/api/types.ts` —— 契约（上一篇 doc 06 会细讲）

```ts
export interface RunSummary {
  run_id: string
  status: RunStatus
  report_id: string | null
  review_feedback_count: number
  caveats_count: number
  error: string | null
}
```

这是后端 `/api/runs` 返回的每个 item 的形状。TS 接口 = Java 的 `record` / DTO 类（字段 + getter，不可变）。

### `src/api/client.ts` —— fetch 包装

```ts
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = useAuth.getState().token
  // ... 拼 header、带 token、fetch、拆 envelope、抛错
  return envelope.data as T
}
```

这个函数干三件事（上一篇 README 也提过）：
1. 带 token
2. 拆掉后端 `{data, error}` 壳子
3. 出错抛 `ApiError`（React Query 会接住）

**为什么返回 `Promise<T>`**：`async` 函数返回 Promise。`T` 是泛型——调用方说「我要 `RunsListResponse`」，它就保证返回那个类型。Java 类比：`CompletableFuture<T> apiFetch(String path)`，泛型 `<T>` 写在调用处 `apiFetch<RunsListResponse>(...)`，相当于 Java 里的 `someMethod.<RunsListResponse>invoke(...)`。

### `src/api/runs.ts` —— React Query Hook

```ts
export function useRuns() {
  return useQuery<RunSummary[]>({
    queryKey: ['runs'],
    queryFn: async () => {
      const res = await apiFetch<RunsListResponse>('/api/runs?limit=50')
      return res.items
    },
  })
}
```

逐项拆：

#### `queryKey: ['runs']`
这个请求的**唯一标识**，React Query 用它当缓存 key。
- 同一个 key 的多个 `useRuns()` 调用 → 只发**一次**请求，结果共享
- 带参数时 key 要包含参数：`['runs', runId]`、`['claims', runId]`
- 想「让缓存失效重新拉」时，也是用 key 操作：`queryClient.invalidateQueries({ queryKey: ['runs'] })`

**Java 类比**：queryKey 就是 Spring Cache `@Cacheable(key = "...")` 里那个 key，或者 Caffeine `Cache<K, V>` 的 K。React Query 在内存里维护一个 `Map<key, 数据>`，每次 `useQuery` 就是 `cache.get(key, () -> queryFn())`：缓存命中直接给值，没命中调 queryFn 拉。

#### `queryFn`
真正发请求的函数，返回 `Promise<数据>`。
- 必须返回 Promise（async 函数天然返回 Promise）
- 抛错 → React Query 把这个 query 标成 `error` 状态
- 成功 → 数据进缓存，组件拿到 `data`

#### 返回值
`useQuery` 返回一个对象，最常用的三个字段：

```ts
const { data, isLoading, error } = useRuns()
```

| 字段 | 含义 |
|---|---|
| `data` | 拿到的数据（第一次请求时是 `undefined`） |
| `isLoading` | **第一次**请求中（true）。注意不是 isFetching |
| `isFetching` | 任何后台请求中（包括刷新）。区别见下 |
| `error` | 出错时的 Error 对象，没错是 null |
| `isError` | boolean，是否出错 |

`isLoading` vs `isFetching` 是新手最容易混的：
- 第一次加载，没缓存：`isLoading=true, isFetching=true`
- 已有缓存，后台刷新：`isLoading=false, isFetching=true`（用户看到旧数据，背景在拉新的）

这就是为什么我们 App.tsx 里写 `isLoading ? <Loader/> : <表格>` —— 第一次才显示转圈，后台刷新时用户继续看旧表格，体验顺滑。

---

## 4. 在 main.tsx 里装好「缓存仓库」

```ts
const queryClient = new QueryClient()

createRoot(...).render(
  <QueryClientProvider client={queryClient}>
    <App />
  </QueryClientProvider>
)
```

`QueryClient` 是整个应用的**缓存仓库**，全局共用一个。包在 `QueryClientProvider` 里，所有子组件的 `useQuery` 都往这一个仓库读写。

**Java 类比**：`QueryClient` 就是 Spring 容器里一个 singleton 的 `CacheManager` bean，全局共用一份。`QueryClientProvider` 包裹根组件，等同于 Spring 的 `ApplicationContext` 注入到所有 `@Service` —— 子组件不需要自己 `new`，直接通过 `useQuery` 拿到缓存能力，类似 Spring 里 `@Autowired CacheManager`。所有组件读写同一个内存 KV 缓存（可以想成 `ConcurrentHashMap<Key, CacheEntry>`，entry 里有数据 + 状态 + 时间戳）。

---

## 5. 轮询：run 还在跑就自动刷新

后端的 run 是异步的：`POST /api/runs` 返回 `status: running`，真正跑完要等。前端怎么知道跑完了？**轮询**——每隔 N 秒重新拉一次，直到 status 不是 running。

React Query 里就是一个配置：

```ts
export function useRun(runId: string) {
  return useQuery({
    queryKey: ['run', runId],
    queryFn: () => apiFetch<RunDetail>(`/api/runs/${runId}`),
    // 关键：refetchInterval 可以是函数，根据数据决定要不要继续刷
    refetchInterval: (query) => {
      const status = query.state.data?.status
      return status === 'running' ? 2000 : false   // 还在跑就 2 秒后再拉；否则停止
    },
  })
}
```

**这就是整个轮询逻辑**。不用 setInterval、不用清理、不用担心组件卸载。React Query 全管：
- 还在 running → 2 秒后再拉
- 变成 approved/aborted → 停止轮询
- 组件卸载 → 自动停止
- 用户切到别的 tab → 暂停（可配）

**这是 React Query 相比手写 useEffect 最大的碾压性优势**。手写轮询大概要 20 行容易出 bug 的代码，这里一行配置。

> 这个 `useRun` hook 我们在里程碑 2（详情页）会真正写进去。这里先看懂原理。

---

## 6. 缓存失效：创建 run 后刷新列表

里程碑 2 会有创建表单。创建成功后，列表要重新拉——不然新 run 不显示。

```ts
import { useMutation, useQueryClient } from '@tanstack/react-query'

function useCreateRun() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: CreateRunRequest) =>
      apiFetch<{ run_id: string }>('/api/runs', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      // 创建成功 → 让 runs 列表的缓存失效 → 触发重新拉取
      queryClient.invalidateQueries({ queryKey: ['runs'] })
    },
  })
}
```

- `useMutation` 管「写操作」（POST/PUT/DELETE），`useQuery` 管「读操作」
- `invalidateQueries` 标记某个 key 的缓存过期，所有用这个 key 的组件会自动重新拉

**Java 类比**：`invalidateQueries` 等同于 Spring `@CacheEvict(key = "...")`，或者 Caffeine `cache.invalidate(key)`。区别在于 React Query 不止"清掉"，还会**自动重拉**那些当前正被订阅的 query —— 把"evict + 触发重新加载"合成一步。这就是为什么不用手动 `setRuns(newList)`：你只声明「这份数据脏了」，框架负责重新拉。

---

## 7. React Query vs 手写：一张表

| 需求 | 手写 useEffect | React Query |
|---|---|---|
| 拉数据 | ~15 行 | `useQuery({queryKey, queryFn})` |
| loading/error 状态 | 自己维护三个 state | 自带 |
| 缓存 | 没有 | 自动 |
| 去重 | 没有 | 同 key 自动合并 |
| 竞态 | 自己加 cancelled flag | 自动处理 |
| 轮询 | 自己 setInterval + 清理 | `refetchInterval` 一行 |
| 创建后刷新列表 | 自己手动 setState | `invalidateQueries` 一行 |
| 出错重试 | 自己写 | `retry` 配置 |
| 窗口聚焦刷新 | 自己加事件 | 默认开启 |

**结论**：服务端数据用 React Query，省下来的代码量和避免的 bug 远超学习成本。

---

## 8. 常见错误 / 新手坑

### 坑 1：queryKey 漏了参数
```ts
// ✗ 两个不同 runId 的详情会共享同一份缓存，串数据
queryKey: ['run']
// ✓ 参数进 key
queryKey: ['run', runId]
```
规则：**影响请求结果的变量，全进 key**。

### 坑 2：queryFn 里忘了 return
```ts
queryFn: async () => {
  await apiFetch(...)   // ✗ 没 return，data 是 undefined
}
queryFn: async () => {
  return await apiFetch(...)   // ✓
}
// 或者直接：
queryFn: () => apiFetch(...)   // ✓ 箭头直接返回
```

### 坑 3：把 queryFn 写成同步
```ts
queryFn: () => { ... }   // 同步函数返回普通值，React Query 会警告
queryFn: () => fetch(...).then(r => r.json())  // ✓ 返回 Promise
```

### 坑 4：在 queryFn 里调 setState
queryFn 应该是纯的「拿数据」。副作用（比如成功后跳转、弹通知）放 `onSuccess` 里，别塞 queryFn。

### 坑 5：轮询停不下来
`refetchInterval` 如果写成固定数字，组件卸载才会停。要「条件停止」就用函数形式，返回 `false`。

---

## 小结

| 概念 | 一句话 |
|---|---|
| 服务端状态 | 从后端来的数据，用 React Query 管 |
| `queryKey` | 请求的唯一标识 + 缓存主键 |
| `queryFn` | 真正发请求的函数，返回 Promise |
| `isLoading` | 第一次加载（无缓存） |
| `isFetching` | 任何后台请求（含刷新） |
| `refetchInterval` | 轮询间隔，函数形式可条件停止 |
| `useMutation` | 写操作（POST/PUT/DELETE） |
| `invalidateQueries` | 标记缓存失效，触发重拉 |

下一篇 [04 路由：React Router](04-routing.md)：列表页点进去到详情页，URL 和组件怎么挂钩。
