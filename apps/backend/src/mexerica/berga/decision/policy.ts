import { z } from 'zod'

import { PROJECT_ID } from '../../projects/schema'
import { councilId, councilVersion } from '../council/types'

const text = z.string().trim().min(1).max(500)
const instant = z.iso.datetime({ offset: true })
const projectId = z.string().regex(PROJECT_ID)

export const choice = z
  .object({
    decision: text,
    reason: text.optional(),
    responsible: text.optional(),
    due: instant.optional(),
    reconsider: text.optional(),
    execution: text.optional(),
    expected: text.optional(),
  })
  .strict()

export const condition = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('date'), at: instant }).strict(),
  z.object({ kind: z.literal('task'), sessionId: councilId }).strict(),
])

const target = z.union([
  z.object({ projectId, revision: councilVersion }).strict(),
  z.object({ sessionId: councilId }).strict(),
])

const confirmed = z.literal(true)
const change = z.discriminatedUnion('action', [
  z.object({ action: z.literal('record'), choice, confirmed }).strict(),
  z.object({ action: z.literal('clear'), confirmed }).strict(),
  z
    .object({
      action: z.literal('publish'),
      projectId,
      revision: councilVersion,
      text,
      noteVersion: councilVersion.optional(),
      confirmed,
    })
    .strict(),
  z
    .object({
      action: z.literal('watch'),
      condition,
      until: instant,
      minutes: councilVersion,
      confirmed,
    })
    .strict(),
  z.object({ action: z.literal('dismiss') }).strict(),
  z
    .object({
      action: z.literal('learn'),
      observed: text,
      factors: text.optional(),
      words: text.max(240),
      meaning: text.max(240),
      target,
      confirmed,
    })
    .strict(),
])

export const decisionChange = z
  .object({
    version: councilVersion,
    sequence: z.number().int().nonnegative(),
    change,
  })
  .strict()

export type DecisionChange = z.infer<typeof decisionChange>
export type Change<K extends DecisionChange['change']['action']> = Extract<
  DecisionChange['change'],
  { action: K }
>
export type Watch = Pick<Change<'watch'>, 'condition' | 'minutes'> & {
  since: Date
  until: Date
  seenAt?: Date
  unavailable?: boolean
}
export type Decision = z.infer<typeof choice> & {
  version: number
  recordedAt: Date
  recommendation?: string
}
export type Journal = {
  sequence: number
  history: Decision[]
  watch?: Watch
  publication?: { projectId: string; noteId: string; decisionAt: Date }
}

export function watchDue(watch: Watch, now: Date, report?: { at: Date; status: string }) {
  if (now >= watch.until) return false
  if (watch.condition.kind === 'date') return now.getTime() >= Date.parse(watch.condition.at)

  return Boolean(
    report &&
    (report.status === 'done' || report.status === 'ready') &&
    report.at > watch.since &&
    report.at <= now,
  )
}

export function validWatch(change: Change<'watch'>, now: Date) {
  const end = Date.parse(change.until)
  const start = now.getTime()

  if (end <= start || end - start > 180 * 86_400_000) return false
  if (change.condition.kind === 'task') return true
  const at = Date.parse(change.condition.at)

  return at > start && at < end
}
