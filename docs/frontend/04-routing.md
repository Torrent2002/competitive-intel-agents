# 学习文档 04：路由（React Router）

> 这一篇是「快速参考」版。讲清楚我们怎么用，不展开 React Router 全部能力。

## Java 类比

| 前端 | Java/Spring 类比 |
|---|---|
| `<BrowserRouter>` | 一个 `DispatcherServlet`，统一接管 URL |
| `<Routes>` | Controller 上的 `@RequestMapping` 整体 |
| `<Route path="/runs/:id" element={<X/>}>` | `@GetMapping("/runs/{id}") public View x(...)` |
| `useParams()` | `@PathVariable String id` |
| `useNavigate()` | `response.sendRedirect(...)`，但是 SPA 内跳，不会刷新整页 |
| `<Link to="/x">` | `<a href="/x">` 但不重新加载页面（SPA 关键） |

## 我们怎么用

**`main.tsx`** 在最外层包了 `<BrowserRouter>`，相当于挂载 dispatcher。

**`App.tsx`** 定义路由表：

```tsx
<Routes>
  <Route path="/" element={<RunsListPage />} />
  <Route path="/new" element={<NewRunPage />} />
  <Route path="/runs/:runId" element={<RunDetailPage />} />
  <Route path="*" element={<NotFoundPage />} />
</Routes>
```

- 顺序无所谓，按 path 匹配
- `:runId` 是动态段，子组件用 `useParams()` 拿
- `*` 兜底，相当于 Spring 的 `@RequestMapping("/**")`

**详情页拿参数**：

```tsx
const { runId } = useParams<{ runId: string }>()
```

**跳转**：

```tsx
// 声明式（首选）
<Link to="/new">+ New Run</Link>

// 命令式（事件回调里）
const navigate = useNavigate()
navigate(`/runs/${id}`)
```

## 关键认知

1. **SPA 路由不发请求**。点击 `<Link>` 改的是 `history.pushState`，URL 变了但浏览器不刷新，React Router 监听 URL 变化决定渲染哪个组件。
2. **服务器要配 history fallback**。生产时用户直接访问 `/runs/xxx` 浏览器会向后端要这个 URL —— 后端必须返回 `index.html` 让 SPA 接管。dev 时 Vite 自动处理；生产部署里程碑 4 会改后端代码。
3. **路由变 = 组件卸载/挂载**。从列表跳到详情，列表组件被销毁（state 丢），详情组件全新挂载。React Query 的 cache 是按 queryKey 存的，所以再回到列表会立刻命中缓存（你不会看到再次 loading）。

## 我们的页面布局

```
App (AppShell 顶栏 + 主区)
├── /         RunsListPage    runs 列表 + [+New Run]
├── /new      NewRunPage      创建表单
├── /runs/:id RunDetailPage   详情 + Tabs(Sources/Claims/Report/Feedback/Raw)
└── *         NotFoundPage
```

`RunDetailPage` 内部的 5 个 tab 没有用嵌套路由 —— 切 tab 不改 URL，省得每个 tab 多一次 unmount/mount。`useState` 控制即可。
