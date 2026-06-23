import { Alert, Anchor } from '@mantine/core'
import { Link } from 'react-router-dom'

export default function NotFoundPage() {
  return (
    <Alert color="gray" title="404">
      页面不存在。<Anchor component={Link} to="/">回到首页</Anchor>
    </Alert>
  )
}