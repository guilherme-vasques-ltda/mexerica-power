// The machines a person's own Bots may run BERGA's work on: their team's agents and
// their own computers, never a teammate's. Read from the registry; nothing is started.
import { authRefusedRuntimes } from '@/lib/claude-code-preview/runtime-auth-refusal'
import { listRuntimeInstances } from '@/lib/claude-code-preview/runtime-catalog'
import { fetchRuntimeQuota } from '@/lib/claude-code-preview/runtime-quota'
import { accountPlan } from '@/mexerica/account-plan'

import { nameOf } from './routing-names'
import { routeText } from './routing-text'

import type { RouteCandidate } from './routing-decide'
import type { BergaScope } from './routing-policy'
import type { RouteLocale } from './routing-text'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

export type OwnMachines = {
  candidates: Map<string, RouteCandidate>
  instances: Map<string, RuntimeInstance>
}

/** A teammate's shared computer shows its owner the work: never a route for someone else's Bot. */
export const isOwnMachine = (instance: RuntimeInstance, userId: string) =>
  !instance.local || (!instance.local.shared && instance.local.ownerUserId === userId)

function blockedWhy(instance: RuntimeInstance, refused: boolean, locale: RouteLocale) {
  const t = routeText(locale)

  if (instance.local && !instance.local.online) return t.blockedOffline
  if (instance.local?.signedIn === false) return t.blockedSignedOut

  return refused ? t.blockedRefused : undefined
}

export async function ownMachines(scope: BergaScope, locale: RouteLocale): Promise<OwnMachines> {
  const listed = await listRuntimeInstances(scope.teamId, scope.userId)
  const ready = listed.filter((instance) => isOwnMachine(instance, scope.userId))
  const refused = await authRefusedRuntimes(scope.teamId)
  const candidates = new Map<string, RouteCandidate>()

  for (const instance of ready) {
    const blocked = blockedWhy(instance, refused.has(instance.id), locale)

    candidates.set(instance.id, {
      id: instance.id,
      label: instance.label,
      provider: instance.provider,
      kind: instance.kind,
      ...nameOf(instance),
      ...(blocked ? { blocked } : {}),
    })
  }

  return { candidates, instances: new Map(ready.map((instance) => [instance.id, instance])) }
}

/** Where the machines and their usage come from; tests swap them, nothing else does. */
export const routingSources = { ownMachines, fetchRuntimeQuota, accountPlan }
