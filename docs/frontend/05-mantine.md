# 学习文档 05：表单与 Mantine

> 快速参考版。讲清 `NewRunPage.tsx` 怎么工作，不展开 Mantine 全部能力。

## Java 类比

| 前端 | Java/Spring 类比 |
|---|---|
| `@mantine/form` 的 `useForm({...})` | 一个 `@ModelAttribute` 表单对象 + Spring `Validator` |
| `form.getInputProps('field')` | Thymeleaf `th:field="*{field}"`：双向绑定 + 错误显示 |
| `validate: { company: v => ... }` | Bean Validation 的 `@NotBlank` + 自定义校验器 |
| `useMutation` | 一个 `@Service` 写操作 + 调用方 |
| `mutation.mutate(body, { onSuccess, onError })` | `service.create(dto)` 返回 future + 成功/失败回调 |
| `mutation.isPending` | Spring 异步任务的"进行中"标记 |
| `notifications.show(...)` | Toast 提示，对应 Spring MVC 的 flash attribute |

## 创建 run 的代码骨架

```tsx
const mutation = useCreateRun()  // 见 api/run-detail.ts

const form = useForm({
  initialValues: { company: '', competitors: [] as string[], ... },
  validate: {
    company: (v) => v.trim() ? null : 'company 必填',
  },
})

function onSubmit(values) {
  mutation.mutate(values, {
    onSuccess: (data) => {
      notifications.show({ message: `已创建 ${data.run_id}` })
      navigate(`/runs/${data.run_id}`)
    },
    onError: (err) => notifications.show({ color: 'red', message: err.message }),
  })
}

<form onSubmit={form.onSubmit(onSubmit)}>
  <TextInput {...form.getInputProps('company')} />
  <TagsInput {...form.getInputProps('competitors')} />
  <Button type="submit" loading={mutation.isPending}>创建</Button>
</form>
```

**两个层次**：
- `useForm` 管「**表单本地状态**」：字段值、校验、错误
- `useMutation` 管「**提交后端**」：发请求、loading、成功/失败回调

互相不重叠。表单只管收输入，mutation 只管发请求。

## Mantine 常用组件速查

| 组件 | 干什么 | Java/前端类比 |
|---|---|---|
| `<TextInput>` | 文本输入 | `<input type="text">` 包了 label/error |
| `<TagsInput>` | 多个字符串（回车添加） | 没有直接对应，类似 GMail "收件人" 字段 |
| `<Switch>` | 布尔开关 | `<input type="checkbox">` 美化版 |
| `<Button loading>` | 按钮，loading=true 时显示转圈且禁用 | 表单提交按钮 |
| `<Alert color title>` | 提示框 | Bootstrap alert |
| `<Tabs>` `<Tabs.List>` `<Tabs.Tab>` `<Tabs.Panel>` | tab 切换 | jQuery UI Tabs |
| `<Badge color>` | 状态标签 | `<span class="badge">` |
| `<Paper withBorder p shadow>` | 带边框的卡片 | Material card |
| `<Stack>` `<Group>` | 纵向/横向排列 | Flexbox 包装器 |
| `<Container size>` | 限宽 + 居中 | Bootstrap container |

## 401 引导

```tsx
{error instanceof ApiError && error.code === 'unauthorized' && (
  <Text size="sm">右上角点 🔑 填入 API token 后会自动重试。</Text>
)}
```

后端没设 `CIA_API_TOKEN` 时 token 输入是摆设；设了之后会因 401 报错，提示用户去顶栏填。填了之后 React Query 不会自动重试（这是它默认行为），但下次 hover/refocus/手动刷新时会重拉，所以提示「填完刷新」即可。

> **优化空间**（不在里程碑 2 里）：填完 token 后自动 `queryClient.invalidateQueries()` 让所有失败 query 自动重拉。这是里程碑 3 可以做的小润色。

## TokenInput 怎么工作

```
顶栏的 🔑 → 点击展开 Popover → 输入框（type=password）
                                  ↓
                          setToken(draft.trim())
                                  ↓
                Zustand persist 中间件 → localStorage
                                  ↓
              apiFetch 下次发请求时 useAuth.getState().token 拿到新值
```

整个 token 路径用 Zustand 一个 store 串起来。没有 prop drilling，没有 Context.Provider，三十行写完。

## 下一篇

[06 TypeScript 契约对齐](06-typescript-contract.md)（还没写，里程碑 3 时写）—— 怎么从后端 dataclass 抄成 TS 接口，以及当后端改字段时怎么快速定位前端要改哪里。
