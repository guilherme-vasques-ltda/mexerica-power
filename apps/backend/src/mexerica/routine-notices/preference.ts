import { createHash, randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { config } from '@/config'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { isEmailConfigured } from '@/lib/email'
import { AppError } from '@/lib/errors'
import { users } from '@/lib/identity/shared'

import {
  activePersonalOwner,
  ownedPersonalTrigger,
} from '../automation-permissions/personal-context'
import { projectBotOfSession } from '../projects/bot-wall'
import { liveOwnerReadsAlone } from '../scheduled-gate/reads/destination'

import type { PermissionScope } from '../automation-permissions/store'
import type { AgentTrigger } from '@/lib/agent/trigger-db'

export type RoutineEmailConsent = {
  revision: string
  destinationKey: string
  at: Date
  sessionId: string
}

export const routineEmailAvailable = () => isEmailConfigured() && !config.email.devLogOtp

const addressSchema = z.email().max(254)

export async function currentRoutineAddress(userId: string) {
  if (!ObjectId.isValid(userId)) return null
  const account = await users().findOne(
    {
      _id: new ObjectId(userId),
      deletedAt: { $exists: false },
      mexericaBlockedAt: { $exists: false },
    },
    { projection: { email: 1, language: 1 } },
  )

  if (!account) return null
  const email = addressSchema.safeParse(account.email?.trim())

  if (!email.success) return null

  return {
    email: email.data,
    language: account.language ?? null,
    key: createHash('sha256')
      .update(JSON.stringify([userId, email.data]))
      .digest('hex'),
  }
}

/** The recipient is the owner of this exact private destination and remains a team member. */
export async function privateRoutineDestination(owner: PermissionScope, trigger: AgentTrigger) {
  const sessionId = trigger.targetSessionId

  if (!sessionId || trigger.triggerType !== 'cron' || trigger.lifecycle === 'draft') return null
  const [active, alone, project] = await Promise.all([
    activePersonalOwner(owner),
    liveOwnerReadsAlone(owner.userId, owner.teamId, sessionId),
    projectBotOfSession(sessionId),
  ])

  return active && alone && !project ? sessionId : null
}

export const routineMissing = () =>
  new AppError(404, 'not_found', 'Routine notice settings not found')

export async function ownRoutine(owner: PermissionScope) {
  const trigger = await ownedPersonalTrigger(owner)

  if (!trigger) throw routineMissing()

  return trigger
}

export async function setRoutineEmail(
  owner: PermissionScope,
  trigger: AgentTrigger,
  destinationKey: string | null,
  now = new Date(),
) {
  const filter = { _id: trigger._id, teamId: owner.teamId, userId: owner.userId }

  const revision = randomUUID()

  if (destinationKey === null) {
    await agentTriggers().updateOne(filter, {
      $unset: { completionEmail: '' },
      $set: { completionEmailEpoch: revision },
    })

    return
  }
  if (!routineEmailAvailable()) throw routineMissing()
  const [sessionId, address] = await Promise.all([
    privateRoutineDestination(owner, trigger),
    currentRoutineAddress(owner.userId),
  ])

  if (!sessionId || !address || address.key !== destinationKey)
    throw new AppError(
      409,
      'routine_notice_destination_changed',
      'Review the current address again',
    )
  const consent: RoutineEmailConsent = {
    revision,
    destinationKey: address.key,
    at: now,
    sessionId,
  }
  const result = await agentTriggers().updateOne(
    {
      ...filter,
      targetSessionId: sessionId,
      updatedAt: trigger.updatedAt,
      completionEmailEpoch: trigger.completionEmailEpoch ?? { $exists: false },
    },
    { $set: { completionEmail: consent, completionEmailEpoch: revision } },
  )

  if (!result.matchedCount)
    throw new AppError(
      409,
      'routine_notice_destination_changed',
      'Review the current routine again',
    )
}
