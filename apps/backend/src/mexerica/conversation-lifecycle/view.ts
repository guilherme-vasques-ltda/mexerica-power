import { automaticLifecycle } from '@/mexerica/task-completion/member'

import { lifecycleOf } from './lifecycle'

import type { AgentConversation } from '@/lib/agent/db/shared'

export async function viewerLifecycle(
  row: AgentConversation,
  userId: string,
  supported = false,
  recent = false,
) {
  const lifecycle = lifecycleOf(row, userId)

  if (!supported) return lifecycle
  const automaticCompletion = await automaticLifecycle(row, userId, recent)

  return automaticCompletion
    ? {
        ...lifecycle,
        settledAt: lifecycle.settledAt ?? automaticCompletion.completedAt,
        automaticCompletion,
      }
    : lifecycle
}
