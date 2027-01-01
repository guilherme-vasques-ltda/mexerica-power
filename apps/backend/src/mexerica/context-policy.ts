import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'

import { readPrepared } from './request-reads/reads'

import type { InstructionActor } from '@/lib/instructions/schema'
import type { ClientSession } from 'mongodb'

export const policyChange = z
  .object({
    field: z.enum(['memory', 'teamInstructions', 'personalInstructions']),
    enabled: z.boolean(),
  })
  .strict()

export async function contextPolicy(
  teamId: string,
  userId?: string | null,
  session?: ClientSession,
) {
  const member =
    userId && ObjectId.isValid(userId)
      ? { $elemMatch: { userId: new ObjectId(userId), deletedAt: { $exists: false } } }
      : undefined
  const read = () =>
    teams().findOne(
      { _id: new ObjectId(teamId), deletedAt: { $exists: false } },
      {
        projection: { memoryOff: 1, instructionsOff: 1, ...(member ? { members: member } : {}) },
        session,
        maxTimeMS: 500,
      },
    )
  const team = await (session
    ? read()
    : readPrepared(`context-policy:${teamId}:${userId ?? ''}`, read))

  return {
    memory: !team?.memoryOff,
    teamInstructions: !team?.instructionsOff,
    personalInstructions: !team?.members?.[0]?.instructionsOff,
  }
}

export async function memoryOn(teamId: string | null, session?: ClientSession) {
  if (!teamId || !ObjectId.isValid(teamId)) return true
  try {
    return (await contextPolicy(teamId, null, session)).memory
  } catch {
    return false
  }
}

export async function savePolicy(actor: InstructionActor, change: z.infer<typeof policyChange>) {
  const personal = change.field === 'personalInstructions'
  const denied = () =>
    new AppError(403, 'forbidden', 'Only an administrator can change team settings')

  if (!personal && actor.role !== 'ADMINISTRATOR') throw denied()
  const field = personal
    ? 'members.$.instructionsOff'
    : change.field === 'memory'
      ? 'memoryOff'
      : 'instructionsOff'
  const { matchedCount } = await teams().updateOne(
    {
      _id: new ObjectId(actor.teamId),
      deletedAt: { $exists: false },
      members: {
        $elemMatch: {
          userId: new ObjectId(actor.userId),
          deletedAt: { $exists: false },
          ...(!personal && { role: 'ADMINISTRATOR' as const }),
        },
      },
    },
    { $set: { [field]: !change.enabled, updatedAt: new Date() } },
  )

  if (!matchedCount) throw denied()

  return contextPolicy(actor.teamId, actor.userId)
}

/** The team pause overrides a personal preference without changing the preference itself. */
export function pausedInstructions(policy: Awaited<ReturnType<typeof contextPolicy>>) {
  return {
    team: !policy.teamInstructions,
    personal: !policy.teamInstructions || !policy.personalInstructions,
  }
}
