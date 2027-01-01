import { z } from 'zod'

import { id } from './command'
import { capacity } from './errors'

import type { RecordState } from './snapshot'

const MAX_MEETING_LINKS = 10_000

export const meetingStep = z
  .object({
    noteId: id,
    stepId: z.string().regex(/^[0-9a-f]{64}$/u),
    replaceTaskId: id.optional(),
  })
  .strict()
  .optional()

type MeetingStep = NonNullable<z.infer<typeof meetingStep>>
export type MeetingLink = Pick<MeetingStep, 'noteId' | 'stepId'> & { taskId: string }

export function linksForNote(record: RecordState | null, noteId: string) {
  const present = new Set(record?.items.map(({ id }) => id))

  return (record?.meetingLinks ?? [])
    .filter((link) => link.noteId === noteId)
    .map(({ stepId, taskId }) => ({ stepId, taskId, deleted: !present.has(taskId) }))
}

/** Undefined means the current link already answers the request, or its confirmation is stale. */
export function linkTask(record: RecordState | null, step: MeetingStep, taskId: string) {
  const { noteId, stepId, replaceTaskId } = step
  const links = record?.meetingLinks ?? []
  const previous = links.find((link) => link.noteId === noteId && link.stepId === stepId)

  if (previous?.taskId !== replaceTaskId) return
  if (previous && record?.items.some(({ id }) => id === previous.taskId)) return
  if (!previous && links.length >= MAX_MEETING_LINKS) capacity()

  return [...links.filter((link) => link !== previous), { noteId, stepId, taskId }]
}
