import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { update } from './command'
import { conflict, notFound } from './errors'

import type { Snapshot } from './model'

/** An armed watch has no timestamp. A completed watch points to the exact completed occurrence. */
export type CompletionNotice = { taskId: string; completedAt?: string }

export const completionNoticeCommand = z
  .object({ ...update, kind: z.literal('item.completion_notice'), enabled: z.boolean() })
  .strict()

export function setCompletionNotice(
  snapshot: Snapshot,
  command: z.infer<typeof completionNoticeCommand>,
) {
  const task = snapshot.items.find((item) => item.id === command.id)

  if (!task) return notFound()
  if (task.rev !== command.baseRev) return conflict()
  if (!command.enabled) return removeCompletionNotice(snapshot, task.id)
  if (task.completedAt || task.archivedAt || task.type === 'appointment')
    throw new AppError(409, 'personal_tasks_notice_closed', 'Choose an open task to follow.')
  if (snapshot.completionNotices?.some(({ taskId }) => taskId === task.id)) return

  snapshot.completionNotices = [...(snapshot.completionNotices ?? []), { taskId: task.id }]
}

export function removeCompletionNotice(snapshot: Snapshot, id: string, onlyArmed = false) {
  if (!snapshot.completionNotices) return
  snapshot.completionNotices = snapshot.completionNotices.filter(
    (row) => row.taskId !== id || (onlyArmed && row.completedAt),
  )
}

export function recordTaskCompletion(
  snapshot: Snapshot,
  sourceId: string,
  taskId: string,
  completedAt: string,
) {
  if (!snapshot.completionNotices) return
  snapshot.completionNotices = snapshot.completionNotices.map((row) =>
    row.taskId === sourceId && !row.completedAt ? { taskId, completedAt } : row,
  )
}
