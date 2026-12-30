import { agentTriggers, liveTriggerShapeFilter } from '@/lib/agent/trigger-db'
import { triggerHistory } from '@/lib/agent/trigger-history'
import { logError } from '@/lib/observability'

import type { InstalledPackage } from './model'
import type { PackageOwner } from './store'
import type { AgentTrigger } from '@/lib/agent/trigger-db'

export const HUMANANA_ROUTINE_KEYS = ['rascunhos-do-dia', 'voz-em-dia'] as const
type RoutineKey = (typeof HUMANANA_ROUTINE_KEYS)[number]
type Candidate = Pick<AgentTrigger, '_id' | 'dedupeKey' | 'name' | 'enabled'>

type RoutineCheck = { key: RoutineKey } & (
  { state: 'unverified' | 'unread' } | { state: 'on' | 'off'; id: string; name: string }
)

function routineKey(dedupeKey: string | undefined, botId: string) {
  const origin = /^bot-import:(?:[a-f0-9]{64}|package:([^:]+)):bot:humanana:([a-z-]+)$/u.exec(
    dedupeKey ?? '',
  )

  if (!origin || (origin[1] !== undefined && origin[1] !== botId)) return

  return HUMANANA_ROUTINE_KEYS.find((key) => key === origin[2])
}

export function matchHumananaRoutines(
  keys: readonly RoutineKey[],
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

export async function readHumananaRoutines(
  { botId, teamId, ownerId }: PackageOwner,
  { packageId, routines }: InstalledPackage,
): Promise<RoutineCheck[]> {
  if (packageId !== 'humanana') return []

  const keys = HUMANANA_ROUTINE_KEYS.filter((key) => routines?.includes(key))

  if (!keys.length) return []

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

    return matchHumananaRoutines(
      keys,
      botId,
      triggers,
      new Set(changes.map((row) => row.triggerId)),
    )
  } catch (error) {
    logError('mexerica.bot_packages.routines_unread', error, { session_id: botId })

    return keys.map((key) => ({ key, state: 'unread' }))
  }
}
