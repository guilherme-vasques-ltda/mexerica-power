import { createHash } from 'node:crypto'
import { z } from 'zod'

import { requestInstances } from '@/lib/agent/devices/local-runtime/instances'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { isActiveTeamMember, listAgentDevicesForUser } from '@/lib/agent/devices/store'

import { isDecisionRoute } from '../../../../../packages/skyberga/src/director-decision.ts'

import type {
  DecisionRoute,
  DecisionState,
} from '../../../../../packages/skyberga/src/director-decision.ts'
import type { Scope } from './proposal-store'

const options = z.object({
  options: z
    .array(
      z.object({
        id: z.string().regex(/^[\w.-]{1,100}$/u),
        route: z.custom<DecisionRoute>(isDecisionRoute),
        label: z.string().max(160).optional(),
      }),
    )
    .max(256),
})
const result = z.object({ score: z.number().min(0).max(1) })
const active = async (userId: string, deviceId: string) => {
  const status = (await runtimePresenceStore().get(userId, deviceId))?.status

  return status?.directorDecision === true && !status.computerPaused
}

const defaults = {
  devices: listAgentDevicesForUser,
  member: isActiveTeamMember,
  active,
  request: requestInstances,
}

type Deps = typeof defaults

/** Discovery carries no chat content. Bind the selection to one owner, team, device and route. */
async function discover({ userId, teamId }: Scope, deps: Deps, deadlineAt = Date.now() + 1800) {
  if (!(await deps.member(userId, teamId))) return []
  const devices = (await deps.devices(userId)).filter(
    (d) => d.userId === userId && !d.box && !d.credentialHash,
  )
  const choices = await Promise.all(
    devices.map(async ({ deviceId, label }) => {
      try {
        if (!(await deps.active(userId, deviceId))) return []
        const target = { userId, teamId, deviceId, actorId: userId }
        const timeoutMs = Math.min(1800, deadlineAt - Date.now())

        if (timeoutMs <= 0) return []
        const reply = await deps.request(
          target,
          { method: 'directorDecision', op: 'list', userId, deviceId, teamId },
          { timeoutMs },
        )
        const list = options.parse(reply.directorDecision).options
        const seen = new Set<string>()
        const counts = new Map<string, number>()

        return list.map(({ id, route, label: source }) => {
          if (seen.has(id)) throw new Error('Duplicate decision connection')
          seen.add(id)
          const ref = createHash('sha256')
            .update(JSON.stringify([userId, teamId, deviceId, id, route]))
            .digest('hex')
          const key = source === 'Skyberga' ? 'sky-' + route : route
          const n = (counts.get(key) ?? 0) + 1

          counts.set(key, n)
          const device =
            (source === 'Skyberga' ? label + ' · Skyberga' : label) +
            (n > 1 ? ' · ' + String(n) : '')

          return { target, localId: id, choice: { id: ref, route, label: device } }
        })
      } catch {
        return []
      }
    }),
  )

  return choices.flat()
}

export async function decisionConnections(scope: Scope, deps = defaults) {
  return (await discover(scope, deps)).map((entry) => entry.choice)
}

export async function personalDecision(
  scope: Scope,
  id: string,
  state: DecisionState,
  deadlineAt: number,
  deps = defaults,
): Promise<number | null> {
  try {
    const source = (await discover(scope, deps, deadlineAt)).find((entry) => entry.choice.id === id)

    if (!source) return null
    const { target, localId } = source
    const { userId, deviceId, teamId } = target
    const timeoutMs = deadlineAt - Date.now()

    if (timeoutMs <= 0) return null
    const reply = await deps.request(
      target,
      {
        method: 'directorDecision',
        op: 'check',
        userId,
        deviceId,
        teamId,
        id: localId,
        state,
        timeoutMs,
      },
      { timeoutMs },
    )

    return Date.now() <= deadlineAt ? result.parse(reply.directorDecision).score : null
  } catch {
    return null
  }
}
