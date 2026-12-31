import { ObjectId } from 'mongodb'

import { agentTriggers, liveTriggerShapeFilter } from '@/lib/agent/trigger-db'
import { triggerHistory } from '@/lib/agent/trigger-history'
import { logError } from '@/lib/observability'

import type { InstalledPackage } from './model'
import type { PackageOwner } from './store'
import type { AgentTrigger } from '@/lib/agent/trigger-db'

type Candidate = Pick<AgentTrigger, '_id' | 'dedupeKey' | 'name' | 'enabled'>

type RoutineCheck = { key: string } & (
  { state: 'unverified' | 'unread' | 'deleted' } | { state: 'on' | 'off'; id: string; name: string }
)

export function routineKey(dedupeKey: string | undefined, botId: string) {
  const origin = /^bot-import:(?:[a-f0-9]{64}|package:([^:]+)):bot:[a-z0-9-]+:([a-z0-9-]+)$/u.exec(
    dedupeKey ?? '',
  )

  if (!origin || (origin[1] !== undefined && origin[1] !== botId)) return

  return origin[2]
}

export function matchPackageRoutines(
  keys: readonly string[],
  botId: string,
  triggers: readonly Candidate[],
  imported: ReadonlySet<string>,
): RoutineCheck[] {
  return keys.map((key) => {
    const matches = triggers.filter((trigger) => {
      const id = trigger._id?.toHexString()

      return id && imported.has(id) && routineKey(trigger.dedupeKey, botId) === key
    })
    const [match] = matches

    return matches.length === 1 && match?._id
      ? { key, state: match.enabled ? 'on' : 'off', id: match._id.toHexString(), name: match.name }
      : { key, state: 'unverified' }
  })
}

/**
 * Of the routines this Agent has nothing for, the ones that came with the package and are gone. One
 * moved to another Agent still exists, and one that never came leaves no record: neither counts.
 */
async function deletedRoutines(
  absent: readonly string[],
  { botId, teamId, ownerId }: PackageOwner,
): Promise<ReadonlySet<string>> {
  if (!absent.length) return new Set()
  const created = await triggerHistory().distinct('triggerId', {
    teamId,
    userId: ownerId,
    targetSessionId: botId,
    actorId: ownerId,
    action: 'created',
    via: 'bot_import',
  })
  const kept = await agentTriggers()
    .find<Pick<AgentTrigger, 'dedupeKey'>>(
      { _id: { $in: created.map((id) => new ObjectId(id)) }, teamId, userId: ownerId },
      { projection: { _id: 0, dedupeKey: 1 } },
    )
    .toArray()
  const elsewhere = new Set(kept.map(({ dedupeKey }) => routineKey(dedupeKey, botId)))
  const gone = absent.filter((key) => !elsewhere.has(key))

  return new Set(created.length - kept.length >= gone.length ? gone : [])
}

export async function readPackageRoutines(
  owner: PackageOwner,
  { routines: keys }: Pick<InstalledPackage, 'routines'>,
): Promise<RoutineCheck[]> {
  if (!keys.length) return []

  const { botId, teamId, ownerId } = owner
  const scope = { teamId, userId: ownerId, targetSessionId: botId }

  try {
    const triggers = await agentTriggers()
      .find<Candidate>(
        { ...scope, ...liveTriggerShapeFilter, dedupeKey: { $regex: '^bot-import:' } },
        { projection: { _id: 1, dedupeKey: 1, name: 1, enabled: 1 } },
      )
      .toArray()
    const ids = triggers.flatMap((trigger) => {
      const key = routineKey(trigger.dedupeKey, botId)

      return trigger._id && key && keys.includes(key) ? [trigger._id.toHexString()] : []
    })
    // The ordinary create API also accepts dedupe keys. The server's creation record proves the origin.
    const changes = ids.length
      ? await triggerHistory()
          .find<{ triggerId: string }>(
            {
              ...scope,
              actorId: ownerId,
              triggerId: { $in: ids },
              action: 'created',
              via: 'bot_import',
            },
            { projection: { _id: 0, triggerId: 1 } },
          )
          .toArray()
      : []

    const here = new Set(triggers.map(({ dedupeKey }) => routineKey(dedupeKey, botId)))
    const deleted = await deletedRoutines(
      keys.filter((key) => !here.has(key)),
      owner,
    )

    return matchPackageRoutines(
      keys,
      botId,
      triggers,
      new Set(changes.map((row) => row.triggerId)),
    ).map((check) => (deleted.has(check.key) ? { key: check.key, state: 'deleted' } : check))
  } catch (error) {
    logError('mexerica.bot_packages.routines_unread', error, { session_id: botId })

    return keys.map((key) => ({ key, state: 'unread' }))
  }
}
