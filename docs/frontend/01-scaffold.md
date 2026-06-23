# 学习文档 01：脚手架解剖

## 这一篇解决什么问题

你刚跑完 `npm create vite@latest frontend -- --template react-ts`，`frontend/` 里冒出来十几个文件。这篇把**每一个文件**讲清楚：它是什么、为什么需要、改它会影响什么。

读完你能回答：
- 浏览器输入 `localhost:5173` 之后，到屏幕上出现文字，中间发生了什么？
- `package.json` 里的 `dependencies` 和 `devDependencies` 有什么区别？
- 为什么有两个 `tsconfig`？
- `npm run dev` 和 `npm run build` 到底在跑什么？

---

## 先建立全局图：一个前端项目怎么跑起来的

后端你熟悉：`mvn spring-boot:run` → JVM 起来 → Tomcat 监听端口 → 收请求。

前端不一样。浏览器不认 TypeScript，也不认你 `import` 的那些库。所以需要一个**翻译 + 打包**的步骤。这个翻译官就是 Vite。

```
你写的源码 (src/*.tsx, TS + JSX)
        │
        │  开发时：npm run dev
        ▼
   Vite 开发服务器 (localhost:5173)
        │  浏览器要 /  → Vite 现场把 main.tsx 翻译成 JS 发过去
        │  浏览器要 /api/runs → Vite 转发给 localhost:8080 (后端)
        ▼
   浏览器执行 JS → 渲染出页面 (这叫 HMR，改代码屏幕自动变)

   ────────────────────────────────────────

        │  打包时：npm run build
        ▼
   Vite 把所有 TS/JSX/依赖 全部翻译+压缩
        │
        ▼
   frontend/dist/   ← 一堆 .js .css 文件
        │
        │  部署时：Python 后端把这个 dist/ 当静态文件服务
        ▼
   用户浏览器 → Python:80 → 拿到 dist/index.html + dist/assets/*.js
```

**记住这两条线**：dev 线（Vite 现场翻译，给你边写边看）和 build 线（Vite 一次性打包成静态文件，给生产用）。

---

## 文件逐一解剖

### 1. `package.json` —— 项目的 `pom.xml`

```json
{
  "name": "frontend",
  "private": true,
  "version": "0.0.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "lint": "eslint .",
    "preview": "vite preview"
  },
  "dependencies": {
    "react": "^19.2.6",
    "react-dom": "^19.2.6"
  },
  "devDependencies": {
    "@vitejs/plugin-react": "^6.0.1",
    "typescript": "~6.0.2",
    "vite": "^8.0.12"
  }
}
```

对照 Java/Maven 理解：

| npm 概念 | Java/Maven 对应 | 解释 |
|---|---|---|
| `package.json` | `pom.xml` / `build.gradle` | 声明项目元信息、依赖、可用命令 |
| `dependencies` | `<scope>compile</scope>` / `implementation` | **运行时**需要的库，会被打进最终产物（React 本身） |
| `devDependencies` | `<scope>test</scope>` / 各种 build 插件 | 只在开发/构建时用，不打进产物（Vite、TypeScript、ESLint） |
| `scripts` | `<build><plugins>` 里的执行目标 / Gradle task | `npm run dev` 像 `mvn spring-boot:run` |
| `node_modules/` | `~/.m2/repository`（但放在项目里） | 装下来的所有依赖，**不要提交 git**（已在 .gitignore） |
| `package-lock.json` | Gradle 的 lockfile / Maven `versions:lock` | 锁死精确版本号，**要**提交 git |

**`scripts` 是什么**：就是命令别名。`npm run dev` 实际执行的是 `vite`。为什么要有这层别名？因为你不用记 Vite 的完整命令，团队统一用 `npm run dev`。相当于 Maven 把 `mvn spring-boot:run` 当作约定命令。

**`^19.2.6` 和 `~6.0.2` 是什么**：版本号约束（Maven 里叫 version range）。
- `^19.2.6` = 允许 19.x.x（小版本/补丁自动升，大版本不升），相当于 Maven `[19.2.6,20)`
- `~6.0.2` = 只允许 6.0.x（只升补丁），相当于 Maven `[6.0.2,6.1)`

npm 比 Maven 默认更严：默认就带「不要随便大升级」的语义。

> **常见坑**：删了 `package-lock.json` 又重装，可能装到不同小版本，导致「我这能跑你那不能跑」。所以 `package-lock.json` 要提交 git（它锁死了精确版本，类似 Gradle 的 lockfile），`node_modules/` 不提交。

---

### 2. `index.html` —— 唯一的 HTML 文件

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>frontend</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

这是整个应用**唯一**的 HTML 文件。注意它 body 里几乎是空的，只有一个 `<div id="root"></div>`。

这跟传统后端渲染 HTML 完全不同。传统是：

```
后端拼好一整个 <html>...<div>列表</div>...</html> 发给浏览器
```

SPA 是：

```
后端只发这个空壳 index.html
    ↓
浏览器看到 <script src="/src/main.tsx">
    ↓
下载并执行 main.tsx（你的 React 代码）
    ↓
React 把组件「塞进」那个 id="root" 的 div 里
```

所以页面上看到的一切，都是 JS 在浏览器里**运行时**画上去的。这就叫 SPA（单页应用）—— 始终只有这一页 HTML，内容靠 JS 动态替换。

**`<div id="root">` 是干嘛的**：React 的「挂载点」。你可以理解为 React 是个投影仪，`#root` 是幕布。所有组件都投到这块幕布上。

---

### 3. `src/main.tsx` —— 应用的入口

```tsx
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
```

这是浏览器加载的第一个 TS 文件（index.html 里指定的）。逐行拆：

```tsx
import { StrictMode } from 'react'          // 从 react 库导入一个工具
import { createRoot } from 'react-dom/client' // 从 react-dom 导入「创建挂载点」的函数
import './index.css'                        // 导入全局样式（副作用导入，不为拿值）
import App from './App.tsx'                 // 导入你写的根组件
```

**`import` 是什么**：相当于 Java 的 `import com.example.react.StrictMode`。大括号 `{ }` 是「具名导入」—— 一个库可能导出很多东西，你只挑需要的几个（类似 Java 的 `import static SomeClass.someMethod`）。不带括号 `import App` 是「默认导入」—— 一个文件默认导出一样东西（Java 里没有完全对应的概念，可以想成"每个文件可以指定一个'主导出'，调用方不用关心它的真名"）。

```tsx
createRoot(document.getElementById('root')!).render(...)
```

- `document.getElementById('root')` —— 浏览器原生 API，找到那个 div
- `!` —— TypeScript 语法，意思是「我保证它不是 null，别警告我」
- `createRoot(...)` —— 拿到这个 div，准备一个 React 挂载点
- `.render(...)` —— 把里面的组件画上去

```tsx
<StrictMode>
  <App />
</StrictMode>
```

这种 `<尖括号>` 写法叫 **JSX**。看起来像 HTML，但它其实是 JS（下一篇 02 专门讲）。这里 `<App />` 表示「把 App 这个组件渲染出来」。`<StrictMode>` 是 React 的一个调试包装器，开发时帮你发现潜在问题（比如忘了清理副作用），生产环境自动忽略。

---

### 4. `src/App.tsx` —— 根组件（脚手架自带一个 demo）

脚手架生成的 `App.tsx` 有一堆示例代码（计数器、logo 旋转）。我们待会儿会**整个清空重写**。现在先看它的结构骨架：

```tsx
function App() {
  return (
    <div>
      <h1>Hello</h1>
    </div>
  )
}

export default App
```

**一个 React 组件就是一个返回 JSX 的函数。** 就这么简单。

- `function App()` —— 普通的 JS 函数
- `return (<div>...</div>)` —— 返回一段「看起来像 HTML 的东西」（其实是 JSX）
- `export default App` —— 把这个函数作为这个文件的默认导出，别人 `import App from './App'` 就能拿到

**`.tsx` 后缀**：就是 `.ts` 加了「允许写 JSX」。TypeScript 看到 `.tsx` 就知道里面的 `<div>` 不是泛型语法错乱，而是 JSX。

---

### 5. `vite.config.ts` —— Vite 的配置（我们要改它）

```ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
})
```

现在它只做一件事：启用 React 插件（让 Vite 能翻译 JSX）。

**我们要加一段 proxy 配置**。为什么？因为开发时：
- 前端跑在 `localhost:5173`（Vite）
- 后端跑在 `localhost:8080`（Python）

你的 React 代码里写 `fetch('/api/runs')`，浏览器会去 `localhost:5173/api/runs` 找——但后端在 8080！直接连 8080 又会有跨域问题（CORS）。

Vite 的 proxy 解决这个：让 Vite 做个中间人。

```ts
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:8080',   // 凡是 /api 开头的请求，转发给 8080
    },
  },
})
```

效果：浏览器请求 `localhost:5173/api/runs` → Vite 拦截 → 转发到 `localhost:8080/api/runs` → 拿到结果返回浏览器。浏览器以为全程都在 5173，没有跨域。

**这是开发期的技巧**。生产时前后端同源（都从 Python:80 出），根本不存在跨域问题。

---

### 6. TypeScript 配置：为什么有三个文件

```
tsconfig.json          ← 总入口，啥也没有，只「引用」下面两个
tsconfig.app.json      ← 给「应用代码」(src/) 用的规则
tsconfig.node.json     ← 给「构建工具代码」(vite.config.ts) 用的规则
```

为什么要分？因为 `src/` 里是你给浏览器跑的代码（要用 DOM 类型、要严格），而 `vite.config.ts` 是给 Node 跑的构建脚本（环境不同）。两套规则不一样，分开管。

你 99% 时间只关心 `tsconfig.app.json`。看几个关键项：

```json
{
  "compilerOptions": {
    "target": "es2023",          // 编译目标：现代浏览器都支持的 JS 版本
    "jsx": "react-jsx",          // 告诉 TS：遇到 JSX 用 react 的转换规则
    "noEmit": true,              // TS 只做类型检查，不真正产出 .js（产出交给 Vite）
    "noUnusedLocals": true,      // 定义了没用到的变量 → 报错
    "noUnusedParameters": true,  // 函数参数没用 → 报错
    "strict": true               // （隐含）开启所有严格检查
  },
  "include": ["src"]             // 只检查 src/ 下的文件
}
```

**`noEmit: true` 很关键**：TypeScript 在这个项目里**只负责检查类型对不对**，不负责生成 JS 文件。生成 JS 是 Vite 干的。TS 就像个只读的 lint 工具。

**`strict`**：开了之后 `null` 不能随便赋给 `string`，函数参数类型必须匹配。新手会觉得烦，但它替你挡掉的 bug 远比它制造的麻烦多。**不要关**。

---

### 7. `eslint.config.js` —— 代码风格检查（相当于 Checkstyle / SpotBugs）

ESLint 检查代码风格和常见错误，类似 Java 的 Checkstyle / SpotBugs / SonarLint。脚手架已经配好了 React 专用规则。

你跑 `npm run lint` 就是它。IDE 里也会实时标红。不用太管它，默认配置够用。

---

### 8. `public/` —— 不需要处理的静态资源

```
public/
└── vite.svg
```

放这里的文件会**原样**复制到打包产物里。比如 favicon、robots.txt。Vite 不会翻译它们。

跟 `src/` 的区别：`src/` 里的东西会被 Vite 处理（翻译 TS、压缩、加 hash 文件名）；`public/` 里的东西直接搬过去。

---

### 9. `.gitignore` —— 哪些不提交

关键两行：

```
node_modules      ← 几百 MB 的依赖，不提交（任何人 npm install 就能重建）
dist              ← 打包产物，不提交（npm run build 就能重建）
```

跟 Java 项目里不提交 `target/`、`build/`、`.gradle/` 一个道理。

---

## 完整的「打开浏览器看到页面」流程

把上面串起来。你跑 `npm run dev` 之后，浏览器访问 `localhost:5173`：

```
1. 浏览器请求 localhost:5173/
2. Vite 返回 index.html（那个空壳）
3. 浏览器读到 <script src="/src/main.tsx">
4. 浏览器请求 /src/main.tsx
5. Vite 现场把 main.tsx 翻译成 JS，返回
6. 浏览器执行这段 JS：
   a. import App from './App'  → 浏览器再请求 App.tsx → Vite 翻译返回
   b. createRoot(...).render(<App />)
   c. App 函数执行，return <div>...</div>
   d. React 把这个 div 画进 #root
7. 屏幕上出现内容
```

整个过程中 Vite 一直在做「按需翻译」：浏览器要哪个文件，它翻译哪个。这就是为什么 Vite 启动只要 200ms——它不预先翻译所有东西，等你来要。

**HMR（热更新）**：你改了 `App.tsx` 保存，Vite 检测到变化，只重新翻译这一个文件，推给浏览器，浏览器**只替换变化的组件**，不刷新整页。这就是你改代码屏幕立刻变的原理。

---

## 我们马上要做的改动

1. **清空 `App.tsx`** 的 demo 代码，换成我们的根组件
2. **改 `vite.config.ts`** 加 proxy
3. **装 4 个库**：Mantine、React Query、React Router、Zustand
4. **删掉** `App.css`、`src/assets/`（demo 用的，不要）
5. **改 `index.html` 的 `<title>`** 为 "Competitive Intel"

这些改动下一阶段边做边讲。这一篇的目标是让你**看懂现状**。

---

## 常见错误 / 新手坑

### 坑 1：`npm run dev` 报 "command not found: vite"
你忘了先 `npm install`。`node_modules/` 里才有 vite。

### 坑 2：改了代码屏幕没变
- 看终端 Vite 有没有报错（TS/语法错会显示在那）
- 浏览器有没有开着控制台报错
- 确认你改的是 `src/` 下的文件，不是别的项目

### 坑 3：`import './App.css'` 报错说找不到
你删了 `App.css` 但 `main.tsx` 或 `App.tsx` 里还 import 它。删 import。

### 坑 4：报 "Cannot use JSX unless '--jsx' flag is provided"
TS 配置里 `jsx` 没设成 `react-jsx`。但我们脚手架已经设好了，一般不会遇到。

### 坑 5：跨域错误（CORS）
浏览器控制台看到 `blocked by CORS policy`。说明你没配 Vite proxy，或者请求写成了绝对地址 `http://localhost:8080/api/...`。**开发时永远写相对路径 `/api/...`**，让 proxy 转发。

---

## 小结

| 文件 | 一句话 |
|---|---|
| `package.json` | 项目的 pom.xml，声明依赖和命令 |
| `index.html` | 唯一的 HTML，空壳，只有一个 #root |
| `src/main.tsx` | 入口，把 React 挂到 #root 上 |
| `src/App.tsx` | 根组件，一个返回 JSX 的函数 |
| `vite.config.ts` | Vite 配置，我们要加 proxy |
| `tsconfig.*.json` | TS 类型检查规则，noEmit、strict |
| `public/` | 原样复制的静态资源 |
| `node_modules/` | 装好的依赖，不提交 |

下一篇 [02 React 基础](02-react-basics.md)：我们开始改代码，用真实例子讲组件、props、state、hooks。
