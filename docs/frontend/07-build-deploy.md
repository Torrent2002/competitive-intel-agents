# 学习文档 07：构建与部署

> 把 React SPA 打进 Python 的 Docker 镜像，`docker compose up` 一条命令出整套。

## 整体架构

dev 时：

```
浏览器 → Vite:5173 (静态文件 + HMR)
          │ /api/* /health /ready 转发
          ▼
        Python:8080 (后端 API)
```

prod 时（**同一个进程同一个端口**）：

```
浏览器 → Python:8080
          ├─ /api/*    → JSON API
          ├─ /health   → liveness
          ├─ /ready    → readiness
          ├─ /assets/* → 缓存一年的静态文件（Vite 打出的 hashed JS/CSS）
          └─ 其他 GET  → index.html (history fallback)
```

**关键决策**：同源部署。Python 自己服务前端静态文件，**没有 CORS 问题、没有第二套部署**。

## Java 类比

| 前端部署概念 | Spring 类比 |
|---|---|
| Vite `dist/` 静态产物 | Spring Boot 打的 `static/` 资源目录 |
| Python 服务 `/assets/*` | Spring 的 `ResourceHttpRequestHandler` |
| history fallback | Spring `<error-page>` 把 404 都路由到 `index.html` 那种把戏 |
| multi-stage Dockerfile | Spring Boot `Dockerfile` 的"先 build jar，再 copy 进 jre 镜像"模式 |

## 后端怎么服务 SPA

`src/competitive_intel_agents/web/__init__.py` 加了一段：

```python
class WebDashboardHandler(BaseHTTPRequestHandler):
    @classmethod
    def _spa_dir(cls):
        # 找 frontend/dist。源码 checkout 和容器内 /app/frontend/dist 都试一遍
        ...

    def do_GET(self):
        # 1. /health /ready 健康检查优先
        # 2. /api/* 走 JSON API
        # 3. /runs/{id}/export 是真实功能（前端会用），优先于 SPA
        # 4. 如果 dist 存在 → SPA 模式
        #    - /assets/* 命中文件 → 服务静态资源（缓存 1 年）
        #    - /assets/* 没命中 → 404（不能假装是 SPA shell）
        #    - 其他 GET → 返回 index.html（history fallback）
        # 5. dist 不存在 → 走老的服务端 HTML 路径（向后兼容）
```

### 两个模式怎么自动切换

- **构建过前端**（`npm run build` 生成 `frontend/dist/`）→ SPA 模式
- **没构建**（纯源码 checkout）→ 老的服务端渲染 HTML

这让贡献者**不需要装 Node 也能跑 backend 测试**。CI 里 backend job 独立跑（不构建前端），所有现有测试照常绿。

### history fallback 是什么

SPA 路由是**客户端**的。点 `<Link to="/runs/abc">` 改 URL 但不发请求，React Router 决定渲染什么。

**但**用户在 `/runs/abc` 这个 URL 上**刷新页面**时，浏览器会向服务器要 `/runs/abc` —— 服务器必须返回 `index.html`，让 SPA 启动后自己渲染那个路由。

> Java 类比：等同于 Spring 把所有 404 都重定向到 `/index.html`，让前端来决定到底是 404 还是有效路由。

代码 30 行就解决：未匹配的 GET 全部 fall through 到 `_serve_spa_index()` 返回 `dist/index.html`。

### 静态文件缓存策略

```python
if url_path.startswith("/assets/"):
    self.send_header("Cache-Control", "public, max-age=31536000, immutable")
else:
    self.send_header("Cache-Control", "no-cache")
```

- `/assets/*` 文件名带 hash（`index-DHKi7asW.js`），内容变了文件名变 → 可以缓存 1 年
- `index.html` 名字固定 → 不缓存，每次都拉新的（不然用户一直拿到旧 SPA 壳子）

这是 SPA 部署的标准缓存策略。Spring Boot 默认的 `ResourceHttpRequestHandler` 也是这套思路。

## Dockerfile：三个 stage

```dockerfile
# Stage 1: 用 Node 构建前端
FROM node:20-alpine AS frontend-builder
WORKDIR /frontend
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund      # 装依赖（缓存层）
COPY frontend/ ./
RUN npm run build                     # 产出 dist/

# Stage 2: 用 Python 装包到独立 prefix
FROM python:3.12-slim AS builder
WORKDIR /build
COPY pyproject.toml README.md ./
COPY src ./src
RUN pip install --no-cache-dir --prefix=/install .

# Stage 3: 干净 runtime 镜像，只拷贝产物
FROM python:3.12-slim AS runner
RUN useradd --create-home --shell /bin/bash --uid 1000 appuser
COPY --from=builder /install /usr/local                          # Python 包
COPY --from=frontend-builder /frontend/dist /app/frontend/dist  # SPA 产物
...
```

**为什么 multi-stage**：runtime 镜像不带 Node、不带 pip 缓存、不带源码——只有运行所需的 site-packages 和 dist。镜像小、攻击面小。

Java 类比：等同于 `FROM maven AS build` 编译 → `COPY --from=build /target/app.jar /app/` 进 JRE 镜像。一个套路。

### 路径契约

backend 找 SPA 时按这两个位置依次试：

```python
candidates = [
    # 源码 checkout: src/competitive_intel_agents → ../../frontend/dist
    Path(__file__).resolve().parents[3] / "frontend" / "dist",
    # 容器内: /app/frontend/dist
    Path("/app/frontend/dist"),
]
```

Dockerfile 把 dist 拷到 `/app/frontend/dist`，对得上。**这一组路径是个隐式契约**，改 Dockerfile 时记得同步。

## CI 改动

`.github/workflows/ci.yaml` 加一个 frontend job：

```yaml
frontend:
  name: frontend build (node 20)
  runs-on: ubuntu-latest
  defaults:
    run:
      working-directory: frontend
  steps:
    - uses: actions/checkout@v4
    - uses: actions/setup-node@v4
      with:
        node-version: "20"
        cache: "npm"
        cache-dependency-path: frontend/package-lock.json
    - run: npm ci --no-audit --no-fund
    - run: npm run build   # tsc + vite build，TS 错 / 编译错都会 fail
```

**两个 job 并行跑**：python 测试 + frontend 编译。两个都过才能合并。

### 为什么不跑 vitest 单测

frontend 现在还没单测。等真正写了再加。**先把基础 build CI 立起来比把每一种检查都堆上更重要**——一个能跑的 CI 比"完美但没建好"的 CI 强。

## 用户使用流程

不变。还是：

```bash
docker compose up -d
open http://localhost:8080
```

差别是：现在打开看到的是 React SPA，不是 Python 字符串拼的 HTML。

## 验证清单

后端测试套件不破：

```bash
PYTHONPATH=src .venv/bin/python -m pytest tests/unit -q
# 316 passed, 1 skipped, 12 xfailed
```

前端 build 通过：

```bash
cd frontend && npm run build
# 1178 modules transformed, 0 errors
```

SPA 模式端到端（手动验过）：

```
GET /              → SPA 壳子 (200, text/html)
GET /runs/anything → SPA 壳子 (200, history fallback)
GET /new           → SPA 壳子 (200, history fallback)
GET /assets/<hash>.js → 200, Cache-Control: max-age=31536000
GET /assets/missing  → 404
GET /api/runs      → JSON (200)
GET /health        → JSON (200)
```

Legacy 模式（删掉 dist）：所有现有 web 测试照常通过。

## 这一篇能讲的故事

面试场景：

> "前端和后端共用一个进程一个端口部署。SPA 静态产物在 Docker 构建时由 node stage 产出，
> 然后 COPY 进 python runtime 镜像。Python 后端根据是否找到 `frontend/dist`
> 自动在 SPA 模式和 legacy HTML 模式之间切换——这让贡献者不需要装 Node 也能跑 backend 测试。
> History fallback 让 React Router 的客户端路由在硬刷新时也能工作。
> 整套部署一条 `docker compose up`，无 CORS、无二次部署。"

简单、闭环、可解释。
