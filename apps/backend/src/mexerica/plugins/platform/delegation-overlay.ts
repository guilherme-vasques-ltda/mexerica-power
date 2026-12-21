import { config } from '@/config'

import { providers } from '../contract'

import { decide } from './policy'
import { pluginStore } from './store'

import type { Provider } from '../adapter'
import type { RecordPlan, Scope } from '../contract'
import type { Services } from '../service'
import type { PolicyDeps } from './policy'

/** Who is asking: the person from the app, or the person's Bot when it is one. */
export type OverlayWho = Scope & { botId?: string }

/** The delegation services the platform has switched off for this asker; empty when none. */
export type Overlay = (
  who: OverlayWho,
  asked: readonly Provider[],
) => Promise<ReadonlySet<Provider>>

export const DELEGATION_INSTANCE = 'default'
const idOf = (provider: Provider) => `mexerica.${provider}`
const ACTION = { operation: 'create', resource: 'coding task' } as const

type Options = { enabled: () => boolean; store: PolicyDeps['store'] }

/**
 * A restrictive overlay on the delegation policy that already exists: it only ever takes a
 * service away. No overlay record for the team, the person or the Bot means the existing policy
 * decides alone; a record switching it off, or any failure to read one, takes it away.
 */
export function createOverlay({ enabled, store }: Options): Overlay {
  const deps: PolicyDeps = {
    store,
    manifests: () => undefined,
    serverAllows: () => true,
    legacy: { ids: new Set(providers.map(idOf)), decide: () => true },
  }

  return async (who, asked) => {
    const off = new Set<Provider>()

    if (!enabled() || asked.length === 0) return off
    const auth = {
      teamId: who.teamId,
      userId: who.userId,
      ...(who.botId ? { botId: who.botId } : {}),
    }

    for (const provider of new Set(asked)) {
      const verdict = await decide(deps, auth, {
        pluginId: idOf(provider),
        instanceId: DELEGATION_INSTANCE,
        action: ACTION,
      })

      if (!verdict.allow) off.add(provider)
    }

    return off
  }
}

export const delegationOverlay = createOverlay({
  enabled: () => config.mexericaPluginPlatform.enabled,
  store: pluginStore,
})

const none: ReadonlySet<Provider> = new Set()

/** The services among `asked` the platform has switched off for this asker. */
export const suspended = (
  deps: Pick<Services, 'overlay'>,
  who: OverlayWho,
  asked: readonly Provider[],
) => (deps.overlay ? deps.overlay(who, asked) : Promise.resolve(none))

/** Whether any step of the plan goes to a service switched off for the plan's Bot. */
export async function planSuspended(
  deps: Pick<Services, 'overlay' | 'store'>,
  scope: Scope,
  plan: RecordPlan,
) {
  if (!deps.overlay) return false
  const ids = new Set(plan.steps.map((step) => step.destination))
  const asked = (await deps.store.connections(scope))
    .filter((c) => ids.has(c.id))
    .map((c) => c.target.provider)

  return (await suspended(deps, { ...scope, botId: plan.botId }, asked)).size > 0
}
