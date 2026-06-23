// run status → Mantine 颜色名的映射。多处复用，单独抽出来。

import type { RunStatus } from '../api/types'

export const STATUS_COLOR: Record<RunStatus, string> = {
  running: 'blue',
  approved: 'green',
  approved_with_caveats: 'yellow',
  needs_more_evidence: 'orange',
  needs_rework: 'orange',
  rework_failed: 'red',
  max_rework_attempts_exceeded: 'red',
  max_attempts_exceeded: 'red',
  aborted: 'gray',
  error: 'red',
}

export function statusColor(status: string): string {
  return STATUS_COLOR[status as RunStatus] ?? 'gray'
}
