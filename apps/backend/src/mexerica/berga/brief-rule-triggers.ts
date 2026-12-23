// The Triggers behind the rules the brief learned: their current name and what they let through.
import { createHash } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { agentTriggers } from '@/lib/agent/trigger-db'

import type { BriefScope } from './brief-store'
import type { ComposioTriggerBinding } from '@/lib/agent/trigger-db'

/** Changes when what the Trigger lets through changes, and not when it is renamed or paused. */
export function filterOf({ event, config: filter }: ComposioTriggerBinding): string {
  const entries = Object.entries(filter).sort(([a], [b]) => a.localeCompare(b))

  return createHash('sha256')
    .update(JSON.stringify([event, entries]))
    .digest('hex')
    .slice(0, 16)
}

export async function readRuleTriggers(scope: BriefScope, ids: string[]) {
  const triggers = await agentTriggers()
    .find(
      {
        _id: { $in: ids.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id)) },
        userId: scope.userId,
        teamId: scope.teamId,
        triggerType: 'composio',
      },
      { projection: { name: 1, composio: 1 } },
    )
    .toArray()

  return new Map(
    triggers.flatMap(({ _id, name, composio }) =>
      composio ? [[String(_id), { name, filter: filterOf(composio) }] as const] : [],
    ),
  )
}
