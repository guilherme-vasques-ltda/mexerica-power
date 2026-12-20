import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { users } from '@/lib/identity/shared'

export type TaskCompletionSetting = { enabled: boolean; since: Date }

const preferenceSchema = z.object({ automaticTaskCompletion: z.boolean() }).strict()

export function preferenceUpdate(input: unknown) {
  return input !== null && typeof input === 'object' && 'automaticTaskCompletion' in input
}

export async function writeTaskCompletionPreference(userId: string, input: unknown) {
  const parsed = preferenceSchema.safeParse(input)

  if (!parsed.success) throw new AppError(400, 'invalid_request', 'Invalid preference')
  const enabled = parsed.data.automaticTaskCompletion
  const account = { _id: new ObjectId(userId), deletedAt: { $exists: false } }

  await users().updateOne(
    { ...account, 'taskCompletion.enabled': enabled ? false : { $ne: false } },
    { $set: { taskCompletion: { enabled, since: new Date() } } },
  )

  return readTaskCompletionPreference(userId)
}

export async function readTaskCompletionPreference(userId: string) {
  const account = await users().findOne(
    { _id: new ObjectId(userId), deletedAt: { $exists: false } },
    { projection: { taskCompletion: 1 } },
  )

  if (!account) throw new AppError(404, 'user_not_found', 'Your account no longer exists')

  return { automaticTaskCompletion: account.taskCompletion?.enabled ?? true }
}

export async function completionAllowedSince(userId: string, since: Date) {
  if (!ObjectId.isValid(userId)) return false
  const account = await users().findOne(
    { _id: new ObjectId(userId), deletedAt: { $exists: false } },
    { projection: { taskCompletion: 1 } },
  )

  return Boolean(
    account &&
    (account.taskCompletion === undefined ||
      (account.taskCompletion.enabled && account.taskCompletion.since <= since)),
  )
}
