# Frontend 学习路径

> 这套文档是给「零前端基础但有后端工程经验」的人写的。
> 不教 JS 语法（你会自己 google），重点讲**每个工具为什么存在、解决什么问题、与你已有的后端经验怎么对应**。

## 阅读顺序

| # | 文档 | 你会学到 | 对应代码产出 |
|---|---|---|---|
| 00 | [项目路线图](00-overview.md) | 这个前端要做什么、技术栈、为什么这么选 | — |
| 01 | [脚手架解剖](01-scaffold.md) | `package.json` / `vite.config.ts` / `tsconfig.json` 每个文件干什么 | `frontend/` 里能跑的空项目 |
| 02 | [React 基础（拿我们的代码讲）](02-react-basics.md) | 组件、JSX、props、state、hooks 在**这个项目**里长什么样 | `App.tsx` 雏形 |
| 03 | [数据层：TanStack Query](03-data-layer.md) | 为什么不用 `fetch + useState + useEffect`；key、polling、cache 是什么 | `useRuns()` Hook |
| 04 | [路由：React Router](04-routing.md) | URL 与组件怎么挂钩；`useParams` / `Link` / `Outlet` | Runs 列表 → 详情页 |
| 05 | [UI 组件库：Mantine](05-mantine.md) | Provider、Theme、Form、Notifications；**用 Mantine 之前先理解它替你做了什么** | 列表表格 + 创建表单 |
| 06 | [TypeScript 与 backend 类型对齐](06-typescript-contract.md) | 怎么把后端 `models.py` 翻成 TS，让前后端契约不漂移 | `api/types.ts` |
| 07 | [Run 详情页：多 Tab + 子查询](07-run-detail.md) | Tab 状态写到 URL；并行 useQuery；`enabled` 控制懒加载 | Sources / Claims / Report tab |
| 08 | [工作流可视化](08-workflow-map.md) | 不引 React Flow 也能用 CSS Grid + 状态推导画出 4-agent 协作图 | Workflow tab |
| 09 | [构建与部署](09-build-deploy.md) | `npm run build` 生成什么；multi-stage Dockerfile；history fallback 是什么 | 集成进现有 Docker |
| 10 | [测试与 CI](10-testing.md) | Vitest、React Testing Library、MSW mock backend；CI job | 加进 `.github/workflows` |

## 写作约定

- **每篇先讲「问题」再讲「方案」** —— 不会上来甩 API。
- **每个新概念配一段对应代码** —— 抽象的 React 教程网上一抓一把，这里只讲在这个 repo 里出现的用法。
- **Java 类比** —— React state ≈ ?；useEffect ≈ ?；React Query ≈ ? 都用你熟悉的 Java/Spring 概念做对照。
- **常见坑写在最后一个章节「常见错误」** —— 我犯过的错你不必再犯一遍。

## 不在这里讲的内容

- CSS / 视觉设计美学（这是工程文档不是设计文档）
- Redux / MobX / Recoil（我们这个项目用不到，学了反而干扰）
- Next.js / SSR（内部工具不需要）
- Webpack 配置细节（Vite 帮你屏蔽了）

需要时去查官方文档：
- [React 官方教程](https://react.dev/learn)
- [TanStack Query 文档](https://tanstack.com/query/latest)
- [Mantine 文档](https://mantine.dev/)
- [Vite 文档](https://vitejs.dev/)

## 你完成这套文档后能做到的

- 理解**任意现代 React 项目**的目录结构与启动流程；
- 看到一个新的 React 组件库，知道「它替我做了什么、我自己写要写多少」；
- 在面试里能讲清楚：「为什么前端要用 React Query 而不是 useEffect」、「为什么我们这个项目不用 SSR」、「TS 的契约对齐对前后端协作的价值」。
