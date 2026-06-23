# 学习文档 00：项目路线图

## 一句话概括

**用 React 把现有那个「Python http.server 手写 HTML 字符串」的 dashboard 换成一个真正的 SPA**，让 agent 协作流程、证据链、rework 都能被「点出来」而不是用文档讲出来。

## 我们要做什么

现状（你看一眼现在的 `web/__init__.py`）：

```python
def render_run_list(workspace) -> str:
    return (
        '<div class="map-toolbar">...</div>\n'
        f"{_render_run_form()}"
        ...
    )
```

后端直接拼 HTML 字符串发回浏览器。1057 行。改一处样式要重启服务、刷新整页。

> **如果用 Java 类比**：等同于一个 Spring Controller 里直接 `return "<div>...</div>" + ...`，把 JSP 模板都不用、直接字符串拼接 HTML 返回。能跑，但维护性极差 —— 改样式要重启 JVM 才能看到，前后端逻辑全混在 Controller 里。

目标：

```
浏览器 ──HTTP──> Python 后端
                    │
       /api/runs   ─┤  返回 JSON
       /api/runs/X ─┤
       /  /assets/ ─┴  返回打包好的 React 静态文件

浏览器拿到 HTML+JS 后，自己渲染、自己路由、自己向 /api/* 要数据。
```

这种架构叫 **SPA（Single Page Application）+ JSON API**。前后端的边界由 `/api/*` 这个 JSON 契约划定，不再混在一起。

## 这个项目的前端要展示什么

不是单纯的 CRUD，而是**审计叙事**。三件事必须让用户能「点出来」：

1. **Agent 协作图**：4 个 agent（Collector / Analyst / Writer / Reviewer）现在各自什么状态、谁在干活。
2. **证据链**：点 report 里的某句话 → 跳到对应 claim → 跳到 claim 引用的 source → 看 source 全文。
3. **Rework 路由**：reviewer 拒绝时，反馈被路由到了谁、为什么、新一轮产出了什么。

这三件事是项目的核心卖点，前端的存在意义就是把它们**视觉化**。普通 CRUD 工具任何模板都能做，但讲清楚这三件事是这个项目独有的。

## 技术栈与决策记录

| 层 | 选择 | 候选 | 为什么是它 |
|---|---|---|---|
| 构建工具 | **Vite** | webpack、CRA、Parcel | CRA 已被官方废弃；webpack 配置噩梦；Vite 启动 200ms，HMR 顺滑 |
| 框架 | **React 18** | Vue、Svelte、Solid | 团队/生态/招聘都最广；项目本身就在 README 里写好了 React |
| 语言 | **TypeScript** | JavaScript | 项目 artifact 字段多（`SourceArtifact` 8 个字段、`AnalysisClaim` 7 个字段），改字段名不被 IDE 红是高风险。**TS 是给你兜底的，不是负担** |
| 路由 | **React Router v6** | TanStack Router、Next.js | Next.js 是全栈框架，我们已经有 Python 后端，不需要它的 SSR/file-routing |
| 数据层 | **TanStack Query v5** | SWR、自己写 useEffect | 后面专门一篇讲 |
| UI 组件 | **Mantine v7** | shadcn/ui、Ant Design、MUI | 零前端基础友好：Table/Form/Tabs/Modal/Notifications 全自带；TS 类型一流；文档极厚 |
| 客户端状态 | **Zustand**（只放 token） | Redux、Recoil、Context | 大部分状态是「服务端状态」走 React Query；客户端只剩 token 一个值，Zustand 三行搞定 |
| Markdown | **react-markdown** | 自己 parse | report sections 已经是 markdown |

**砍掉的东西**（这次不上）：
- ~~Tailwind CSS~~ → Mantine 的 sx prop 已经够用，少学一套工具类
- ~~React Flow~~ → 工作流图先用 CSS 画，第三阶段再上
- ~~React Hook Form + Zod~~ → 用 `@mantine/form`，少一个依赖
- ~~Recharts~~ → 这次不画图表
- ~~SSR / Next.js~~ → 内部工具，不需要
- ~~WebSocket / SSE~~ → 先轮询，第三阶段再考虑

**结论**：依赖只有 7 个核心包。新手能看懂的最小集合。

## 后端契约（不要改它，前端去对齐）

backend `/api/*` 已经设计得很合理（在 `src/competitive_intel_agents/web/api.py` 里），我们直接用：

```text
GET  /api/runs                          → { items: Run[], total, limit, offset }
POST /api/runs                          → { run_id, status }   (201/202)
GET  /api/runs/{id}                     → 单个 run 详情 + review_feedback + caveats
GET  /api/runs/{id}/sources             → { items: Source[], total }
GET  /api/runs/{id}/claims              → { items: Claim[], total }
GET  /api/runs/{id}/report              → 报告 JSON（或 Accept: text/markdown）
GET  /health                            → liveness probe
GET  /ready                             → readiness probe
```

所有 `/api/*` 的响应都是这个 envelope：

```json
{ "data": <payload>,  "error": null }
{ "data": null,       "error": { "code": "...", "message": "..." } }
```

前端 `api/client.ts` 会统一拆这个壳子，组件层只看到 `data`。

**鉴权**：环境变量 `CIA_API_TOKEN` 控制；设了之后每个 `/api/*` 请求都要 `Authorization: Bearer <token>`。前端会做一个 token 输入面板，存 localStorage。

## 落地节奏

按四个里程碑推进，每个里程碑都有「能跑起来给你看」的产出：

### 里程碑 1：跑起来（半天）
- Vite 脚手架
- 配 Vite proxy 到 `localhost:8080`
- 一个最简首页，调通 `/api/runs`
- **你看到**：浏览器里能列出现有的 run

### 里程碑 2：核心 CRUD（2-3 天）
- Runs 列表 + 创建 run 表单
- Run 详情页 4 个 tab：Sources / Claims / Report / Raw JSON
- Token 输入 + 401 引导
- **你看到**：能完整跑一个 run 并看到所有 artifact

### 里程碑 3：审计叙事（2-3 天）
- Workflow 协作图（CSS Grid 版）
- Feedback 时间线
- Claim ↔ Source 跳转高亮
- **你看到**：一次 rework 在前端完整呈现

### 里程碑 4：交付（1-2 天）
- multi-stage Dockerfile
- Python 加静态文件路由
- 老 HTML 路由全摘掉
- 加进 CI
- **你看到**：`docker compose up` 出来的就是 React 版

## 你需要的心智模型

如果你只记三件事：

1. **前端是一个「投影仪」**：它本身不存任何业务事实，只是把后端的 JSON 用合适的方式画给人看。永远不要在前端"算业务"。
2. **状态分两类**：服务端状态（用 React Query）、客户端状态（用 useState 或 Zustand）。混在一起就是地狱。
3. **TypeScript 是给你的**，不是给电脑的。把 backend 的字段抄成 TS 接口的那十分钟，会替你省掉之后两小时的调试。

下一篇：[01 脚手架解剖](01-scaffold.md) —— 我们要起项目了，每个生成的文件都讲清楚。
