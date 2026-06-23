# 学习文档 02：React 基础（拿我们的代码讲）

> 这一篇不抽象地讲 React，而是逐段拆 `frontend/src/` 里我们已经写好的代码。
> 每个概念配一段你能在仓库里打开看到的真实文件。

读完你能回答：
- 什么是组件？什么是 JSX？
- props 和 state 有什么区别？
- 为什么要有 hooks（`useState` / `useEffect`）？
- "组件就是一个返回 JSX 的函数" 这句话到底意味着什么？

---

## 1. 组件 = 一个返回 JSX 的函数

打开 `src/App.tsx`，看最核心的结构（去掉细节）：

```tsx
export default function App() {
  const { data: runs, isLoading, error } = useRuns()

  return (
    <Container size="md" py="xl">
      <Title order={2} mb="xs">Competitive Intel</Title>
      ...
    </Container>
  )
}
```

**一个 React 组件就是一个普通的 JS 函数，它返回一段 JSX。** 就这一句话是 React 的全部基础。

- 函数名 `App` —— 大写开头是 React 的硬规矩。小写开头 React 会当成 HTML 标签（`<app>`）而不是组件。
- 函数体里先做一些计算（这里是调 `useRuns()` 拿数据）。
- `return (...)` 返回要画到屏幕上的东西。

**Java 类比**：组件像一个**纯函数 + 视图模板**的合体：`render(props, state) -> 一段虚拟 DOM`。最接近的对照是 Spring MVC 里「Controller 准备 Model」+「Thymeleaf/JSP 渲染视图」两步合并成一个函数。同样的输入，渲染同样的输出。React 的工作就是在输入变了之后，重新调这个函数，把新输出和旧输出做 diff，只改屏幕上变化的那一小块。

---

## 2. JSX = 「写起来像 HTML 的 JS」

```tsx
return (
  <Container size="md" py="xl">
    <Title order={2} mb="xs">Competitive Intel</Title>
    <Text c="dimmed" mb="xl">证据优先的竞品分析工作流</Text>
  </Container>
)
```

这看起来像 HTML，但它**不是字符串**，是 JS（所以文件后缀是 `.tsx`）。浏览器其实不认识 JSX，是 Vite 在背后把它翻译成普通的 JS 函数调用：

```js
// JSX <Container size="md">...</Container> 大致翻译成：
React.createElement(Container, { size: 'md' }, ...children)
```

你不用关心翻译后的样子，只要记住 **JSX 的几条规矩**：

### 规矩 1：标签必须闭合
```tsx
<img src="x" />        // ✓ 自闭合要带 /
<Container>...</Container>  // ✓
<img src="x">          // ✗ 会报错
```

### 规矩 2：`class` 要写成 `className`
HTML 里是 `class`，JSX 里是 `className`（因为 `class` 是 JS 保留字）。
我们代码里：
```tsx
<Table.Tr key={run.run_id}>   // ✓ Mantine 组件用点号组合
```

### 规矩 3：花括号 `{}` 里可以写任何 JS 表达式
```tsx
<Badge color={STATUS_COLOR[run.status]} variant="light">
  {run.status}
</Badge>
```
- `color={STATUS_COLOR[run.status]}` —— `color` 是个属性，`{}` 里是 JS 表达式，算出来传进去
- `{run.status}` —— 标签之间的内容也可以是 `{}` 包起来的 JS，这里把状态文字渲染出来

**这是 JSX 最强大的地方**：HTML 和 JS 混在一起，不用像 Java Web 那样学一套新的模板语法（JSP `<c:if>`、Thymeleaf `th:if`、Freemarker `<#if>`），就是 JS。条件、循环、函数调用都直接用 JS 写。

### 规矩 4：条件渲染用 `&&` 或三元
看我们 App.tsx 里这三种状态：

```tsx
{isLoading && (
  <Center><Loader /></Center>
)}

{error && (
  <Alert color="red" title="加载失败">{error.message}</Alert>
)}

{runs && runs.length > 0 && (
  <Table striped highlightOnHover>...</Table>
)}
```

- `A && <组件 />` —— A 为真就渲染，假就什么都不画（`&&` 返回 false，React 跳过 false/null/undefined）
- 要二选一就用三元：`{isOk ? <A/> : <B/>}`

这比后端模板的 `{% if %}{% endif %}` 灵活，因为这就是 JS 的逻辑运算符。

---

## 3. props：父传子的参数

组件可以接收参数，叫 **props**。看 Mantine 的 `Title`：

```tsx
<Title order={2} mb="xs">Competitive Intel</Title>
```

`order`、`mb` 就是传给 `Title` 组件的 props。`Title` 内部大概是：

```tsx
function Title({ order, mb, children }: TitleProps) {
  // order=2 → 渲染成 <h2>，mb=xs → 加下边距
  return <h2 style={{ marginBottom: mb }}>{children}</h2>
}
```

注意几个点：
- props 是个对象，解构出来用：`{ order, mb, children }`
- `children` 是特殊 prop，代表「标签之间夹的内容」。`<Title>Competitive Intel</Title>` 里 "Competitive Intel" 就是 children
- **props 是只读的**。子组件不能改 props，只能用。要变的东西用 state（下一节）

**Java 类比**：props 就是方法参数。`void renderTitle(int order, String mb, Node children)`。父组件调用时传值，子组件只读不改 —— 等同于 Java 里给方法参数加 `final` 关键字。

我们自己写一个带 props 的组件看看（这段是教学示例，不在代码里）：

```tsx
function StatusBadge({ status }: { status: RunStatus }) {
  return (
    <Badge color={STATUS_COLOR[status]} variant="light">
      {status}
    </Badge>
  )
}

// 用的时候：
<StatusBadge status={run.status} />
```

这就是「组件复用」的本质：把一段 JSX + 逻辑封装成函数，参数化后到处调。

---

## 4. state：组件自己内部会变的值

看 `App.tsx` 里我们暂时没用 state，因为数据来自 React Query（下一节讲）。但脚手架原来那个计数器是经典例子：

```tsx
function Counter() {
  const [count, setCount] = useState(0)   // 声明一个 state

  return (
    <button onClick={() => setCount(count + 1)}>
      Count is {count}
    </button>
  )
}
```

逐行拆：
- `useState(0)` —— 声明一个状态，初始值 0。返回一个**二元数组** `[当前值, 修改函数]`
- `const [count, setCount] = ...` —— 解构出来。`count` 是当前值，`setCount` 是改它的函数
- `onClick={() => setCount(count + 1)}` —— 点击时调 `setCount`，把 count 加 1
- `{count}` —— 当前值显示在按钮上

**为什么不能直接 `count = count + 1`？** 因为组件是函数，`count` 就是个局部变量，函数返回后就没了。`useState` 做的事是：把这个值存在 React 那里，每次组件重新执行时 React 把最新值还给你。**调 `setCount` 会通知 React「值变了」，React 就重新执行整个组件函数**，用新值渲染。

**Java 类比**：state 像一个对象实例的**字段**（field）。普通局部变量像方法内的局部变量。`setCount` 像 setter —— 但跟 Java 的 setter 关键区别在于：调了之后**触发组件函数重新执行 + 重画 UI**，不只是改个字段值。最接近的反例是 Swing：Java Swing 里你 `label.setText(x)` 是命令式改 UI；React 里你 `setCount(x)` 是改"数据源"，UI 自己跟着变。

### state vs props 一句话区分
- **props**：外面传进来的，只读。像函数参数。
- **state**：组件自己存的，可改。改了会触发重新渲染。像实例字段（field）。

---

## 5. hooks：函数式组件的「超能力」

`useState` 就是一个 **hook**。hook 是 React 给函数组件加的能力，名字都以 `use` 开头。你已经见过几个：

| hook | 干什么 | 我们哪用到了 |
|---|---|---|
| `useState` | 存可变值 | 计数器示例 |
| `useEffect` | 副作用（请求数据、订阅、定时器） | 我们用 React Query 替代了，下一篇讲为什么 |
| `useQuery`（React Query 提供） | 拉数据 + 缓存 + 状态 | `useRuns()` 里 |
| `useParams`（React Router） | 读 URL 参数 | 下一篇详情页 |

**hooks 的两条铁律**（违反必出 bug）：
1. **只能在组件函数的最顶层调**，不能在 if/for 里调，不能在嵌套函数里调。
2. **只能在 React 函数组件或自定义 hook 里调**，不能在普通函数里调。

为什么？因为 React 靠**调用顺序**来对应每个 hook 的状态。你第一次渲染调了 `useState`、`useQuery`，React 记住「第 1 个是 count，第 2 个是 query」。第二次渲染它按同样的顺序取出来。如果你放进 if 里，顺序就可能变，对应关系就乱了。

```tsx
// ✗ 错：条件里调 hook
function Bad({ show }) {
  if (show) {
    const [x, setX] = useState(0)  // 顺序会变！
  }
}

// ✓ 对：永远先调，内部再判断
function Good({ show }) {
  const [x, setX] = useState(0)
  return show ? <div>{x}</div> : null
}
```

---

## 6. 列表渲染：`.map()`

看 App.tsx 渲染表格行的部分：

```tsx
{runs.map((run) => (
  <Table.Tr key={run.run_id}>
    <Table.Td style={{ fontFamily: 'monospace' }}>{run.run_id}</Table.Td>
    <Table.Td>
      <Badge color={STATUS_COLOR[run.status]} variant="light">
        {run.status}
      </Badge>
    </Table.Td>
    <Table.Td>{run.review_feedback_count}</Table.Td>
    <Table.Td>{run.caveats_count}</Table.Td>
  </Table.Tr>
))}
```

React 里渲染列表 = 对数组 `.map()`，每个元素返回一段 JSX。这跟 Java Stream 一个味儿：

```java
// Java
runs.stream()
    .map(run -> renderRow(run))
    .collect(Collectors.toList());
```

```tsx
// React
{runs.map((run) => <Table.Tr key={run.run_id}>...</Table.Tr>)}
```

**`key` 是什么，为什么必须有**：React 用 key 来识别「列表里哪个元素是哪个」。当你增删行时，React 靠 key 决定是复用还是重建。**key 必须稳定且唯一**——用 `run_id` 这种业务 id，千万别用数组下标 `index`（下标在增删时会错位，导致状态串行）。

**Java 类比**：key 就是数据库主键 / JPA `@Id`。React 在「虚拟 DOM diff」时拿 key 当身份标识，决定是复用同一个组件实例还是销毁重建。等同于 `equals()` + `hashCode()` 用主键算出来的那种业务身份。

---

## 7. 事件处理

```tsx
<button onClick={() => setCount(count + 1)}>
```

- `onClick` 是 props（注意驼峰，不是 HTML 的 `onclick`）
- 值是一个函数，点击时被调用
- 一般写成箭头函数 `() => ...`，因为常常要带参数或阻止默认行为

我们项目里暂时没按钮，里程碑 2 的创建表单会有 `onSubmit`。

---

## 8. 把今天的代码串起来理解

回头看 `App.tsx` 的执行流程：

```
1. App() 函数被 React 调用
2. useRuns() —— 向 React Query 要 runs 数据
   - 第一次：还没数据 → isLoading=true，React Query 后台开始 fetch /api/runs
   - 函数继续往下，return 出「Loading」界面
3. fetch 回来后，React Query 通知 React「数据来了」
4. React 重新调用 App() 函数
   - 这次 useRuns() 返回 data=[...], isLoading=false
   - return 出「表格」界面
5. React 把新界面和旧界面 diff，只把 Loading 换成表格
```

**关键认知**：组件函数会被 React **反复调用**。每次 props/state 变了，React 就重新调一次。你的代码要写得「无论调多少次，结果都正确」——这就是为什么 React 强调纯函数、副作用要隔离（`useEffect` 或 React Query）。

---

## 常见错误 / 新手坑

### 坑 1：`<myComponent />` 不工作
组件名必须大写开头。`<MyComponent />` ✓，`<myComponent />` 会被当成 HTML 标签。

### 坑 2：忘了 `key`
React 控制台会黄色警告 "Each child in a list should have a unique key"。列表渲染一定加 key，用业务 id。

### 坑 3：直接改 state
```tsx
// ✗ 不会触发重新渲染
runs.push(newRun)

// ✓ 用 setter
setRuns([...runs, newRun])
```
state 必须用 setter 替换整个值，不能原地改（要当成不可变）。

### 坑 4：在 if 里调 hook
见第 5 节铁律。控制台会报 "React Hook is called conditionally"。

### 坑 5：把对象当 props 传错
```tsx
<Badge color={STATUS_COLOR[run.status]}>  // ✓ color="green"
<Badge color="STATUS_COLOR[run.status]">  // ✗ 变成字符串字面量
```
要传 JS 值就用 `{}`，要传字符串字面量才用引号。

---

## 小结

| 概念 | 一句话 | Java 类比 |
|---|---|---|
| 组件 | 返回 JSX 的函数 | "Controller 准备 Model" + "Thymeleaf 渲染" 合并成一个函数 |
| JSX | 像 HTML 的 JS 语法 | 模板引擎（JSP/Thymeleaf）的进化版，但用 JS 而不是新语法 |
| props | 父传子的只读参数 | 加了 `final` 的方法参数 |
| state | 组件内部可变值 | 实例字段（field）+ setter，但 setter 会触发"重画" |
| hook | 给函数组件加能力的函数（use 开头） | 字段注入（`@Autowired`）/ AOP 注解（`@Transactional`），声明式拿到能力 |
| key | 列表元素的身份标识 | JPA `@Id` / 数据库主键 |
| 事件 | `onClick={() => ...}` | Swing `addActionListener(e -> ...)` |

下一篇 [03 数据层：TanStack Query](03-data-layer.md)：详细讲 `useRuns()` 那个 hook 为什么这么写，以及为什么不用 `fetch + useState + useEffect`。
