export type TaskStatus = 'todo' | 'doing' | 'done' | 'cancelled'
export type TaskSide = 'sent' | 'received'
export type TaskAction = 'edit' | 'start' | 'complete' | 'cancel' | 'answer'

export const openStatuses = ['todo', 'doing'] as const

export function nextStatus(
  status: TaskStatus,
  side: TaskSide,
  action: TaskAction,
): TaskStatus | null {
  if (status === 'done' || status === 'cancelled') return null
  if (side === 'sent') {
    if (action === 'cancel') return 'cancelled'

    return status === 'todo' && action === 'edit' ? 'todo' : null
  }
  if (action === 'answer') return null
  if (action === 'complete') return 'done'

  return status === 'todo' && action === 'start' ? 'doing' : null
}
