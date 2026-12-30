import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { absent, eligible, fenceAccounts } from './access'

import type { Actor } from './access'
import type { SharedTask } from './collection'
import type { NuphosTeamDoc } from '@/lib/identity/shared'
import type { ClientSession } from 'mongodb'

const label = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^[^\p{Cc}\p{Zl}\p{Zp}]+$/u)

export const questionField = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('number'), unit: label }),
  z.strictObject({
    kind: z.literal('choice'),
    options: z
      .array(label)
      .min(2)
      .max(5)
      .refine((options) => new Set(options).size === options.length),
  }),
])
export const questionValue = z.number().min(0).max(1_000_000_000_000)

export type QuestionField = z.infer<typeof questionField>
export type PersonQuestion = {
  runId: ObjectId
  field: QuestionField
  answer?: number
}

export function personQuestionCounterpart(actor: Actor): ObjectId | null {
  const tasks = config.mexericaSharedTasks
  const team = actor.teamId.toHexString()
  const user = actor.userId.toHexString()
  const pair = tasks.pairs.get(team)

  if (
    !config.mexericaWorkflows ||
    !tasks.read ||
    !tasks.write ||
    tasks.teamMembers ||
    tasks.questionPilotTeam !== team ||
    !pair
  )
    return null
  if (pair[0] === user) return new ObjectId(pair[1])
  if (pair[1] === user) return new ObjectId(pair[0])

  return null
}

export function questionBindingsCurrent(task: SharedTask, team: NuphosTeamDoc) {
  const recipient = personQuestionCounterpart({ teamId: task.teamId, userId: task.sender.userId })

  return (
    recipient?.equals(task.assignee.userId) === true &&
    [task.sender, task.assignee].every(
      ({ userId, joinedAt, revokedAt }) =>
        !revokedAt && eligible(team, userId)?.joinedAt.getTime() === joinedAt.getTime(),
    )
  )
}

export async function fenceQuestionBindings(
  task: SharedTask,
  team: NuphosTeamDoc,
  session: ClientSession,
) {
  if (!questionBindingsCurrent(task, team)) throw absent()

  return fenceAccounts(session, [task.sender.userId, task.assignee.userId])
}

export function invalidAnswer(value: number | undefined, field: QuestionField) {
  if (!questionValue.safeParse(value).success) return true

  return (
    field.kind === 'choice' && (!Number.isInteger(value) || (value ?? -1) >= field.options.length)
  )
}

export function questionAnswer(field: QuestionField, value: number) {
  return field.kind === 'number' ? `${value} ${field.unit}` : field.options[value]
}

export const questionConflict = () =>
  new AppError(409, 'workflow_question_changed', 'The question changed or is no longer open')
