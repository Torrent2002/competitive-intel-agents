// 新建 run 表单。用 @mantine/form。
// 提交成功后弹通知 + 跳转到详情页。

import { useNavigate } from 'react-router-dom'
import { useForm } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import {
  Title, Text, Stack, TextInput, TagsInput, Switch, Button, Alert, Group,
} from '@mantine/core'
import { useCreateRun } from '../api/run-detail'
import { ApiError } from '../api/client'

export default function NewRunPage() {
  const navigate = useNavigate()
  const mutation = useCreateRun()

  const form = useForm({
    initialValues: {
      company: '',
      market: '',
      competitors: [] as string[],
      questions: [] as string[],
      real_web: false,
      real_model: false,
    },
    validate: {
      company: (v) => (v.trim() ? null : 'company 必填'),
    },
  })

  function onSubmit(values: typeof form.values) {
    mutation.mutate(
      {
        company: values.company.trim(),
        market: values.market.trim() || null,
        competitors: values.competitors.map(s => s.trim()).filter(Boolean),
        questions: values.questions.map(s => s.trim()).filter(Boolean),
        real_web: values.real_web,
        real_model: values.real_model,
      },
      {
        onSuccess: (data) => {
          notifications.show({ color: 'green', message: `已创建 ${data.run_id}` })
          navigate(`/runs/${encodeURIComponent(data.run_id)}`)
        },
        onError: (err: Error) => {
          notifications.show({ color: 'red', title: '创建失败', message: err.message })
        },
      },
    )
  }

  return (
    <Stack maw={640}>
      <Title order={2}>New Run</Title>
      <Text c="dimmed" size="sm">填写公司和竞品，启动一次分析。real_web / real_model 默认关闭，跑 fake 流程。</Text>

      <form onSubmit={form.onSubmit(onSubmit)}>
        <Stack>
          <TextInput
            label="Company"
            placeholder="Notion"
            withAsterisk
            {...form.getInputProps('company')}
          />
          <TextInput
            label="Market"
            placeholder="productivity（可选）"
            {...form.getInputProps('market')}
          />
          <TagsInput
            label="Competitors"
            placeholder="按回车添加，比如 Obsidian"
            {...form.getInputProps('competitors')}
          />
          <TagsInput
            label="Questions"
            placeholder="按回车添加，比如 定价策略"
            {...form.getInputProps('questions')}
          />
          <Group>
            <Switch
              label="real_web（调真实搜索）"
              {...form.getInputProps('real_web', { type: 'checkbox' })}
            />
            <Switch
              label="real_model（调真实模型）"
              {...form.getInputProps('real_model', { type: 'checkbox' })}
            />
          </Group>
          {(form.values.real_web || form.values.real_model) && (
            <Alert color="orange" title="注意">
              将会调用外部 API / 消耗 token。确认网络环境与 budget 后再继续。
            </Alert>
          )}
          {mutation.error && (
            <Alert color={mutation.error instanceof ApiError && mutation.error.code === 'unauthorized' ? 'yellow' : 'red'}>
              {mutation.error.message}
            </Alert>
          )}
          <Group justify="flex-end">
            <Button variant="subtle" onClick={() => navigate('/')}>取消</Button>
            <Button type="submit" loading={mutation.isPending}>创建</Button>
          </Group>
        </Stack>
      </form>
    </Stack>
  )
}