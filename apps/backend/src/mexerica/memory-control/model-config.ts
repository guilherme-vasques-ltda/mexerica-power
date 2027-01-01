import { z } from 'zod'

import { config } from '@/config'

import { emailVerified, mexericaAiAllowed } from '../ai-gateway-account'

import { ownConnections } from './own-connection'

import type { OwnConnection, OwnPick } from './own-connection'
import type { Owner } from './settings'

export const memoryEfforts = ['default', 'low', 'medium', 'high'] as const
export const memoryModelSelection = z
  .object({ routeId: z.string().min(1).max(100), effort: z.enum(memoryEfforts) })
  .strict()
export type MemoryModelSelection = z.infer<typeof memoryModelSelection>
export const ownSelection = z
  .object({
    runtimeId: z.string().trim().min(1).max(512),
    model: z.string().trim().min(1).max(200),
  })
  .strict()
/** `null` is Local. Nothing saved is automatic. */
export type MemoryChoice = MemoryModelSelection | OwnPick | null

const muse = 'meta/muse-ember-1.1'
const supported = new Set(['openrouter', 'openai', 'anthropic', 'google-ai-studio', 'deepseek'])

export function memoryModelCatalog(routes = config.mexericaAiGateway.routes) {
  return routes.flatMap(({ id, route }) => {
    const [provider, ...path] = route.split('/')

    if (!provider || !supported.has(provider) || !path.length) return []
    const model = path.join('/')
    const recommended = provider === 'openrouter' && model === muse
    const efforts: readonly (typeof memoryEfforts)[number][] =
      provider === 'openrouter' || provider === 'openai' ? memoryEfforts : ['default']

    return [{ id, provider, model, recommended, efforts }]
  })
}

type CatalogModel = ReturnType<typeof memoryModelCatalog>[number]
export type Helper =
  { own: OwnPick } | { route: CatalogModel; effort: MemoryModelSelection['effort'] }

/** The person's choice always wins. A missing one never falls back to another company. */
export function selectHelper(
  choice: MemoryChoice | undefined,
  catalog: readonly CatalogModel[],
  connections: readonly OwnConnection[],
): Helper | undefined {
  if (choice === null) return
  if (choice === undefined) {
    const own = connections.find(({ inUse }) => inUse)

    if (own) return own.online ? { own: { runtimeId: own.runtimeId, model: own.model } } : undefined
    const route = catalog.find(({ recommended }) => recommended)

    return route && { route, effort: 'low' }
  }
  if ('runtimeId' in choice) {
    const own = connections.find(({ runtimeId }) => runtimeId === choice.runtimeId)

    return own?.online && own.models.includes(choice.model) ? { own: choice } : undefined
  }
  const route = catalog.find(({ id }) => id === choice.routeId)

  if (route?.efforts.includes(choice.effort)) return { route, effort: choice.effort }
}

/** Mexerica pays for the recommended model, up to the server's daily limit, for any confirmed account. */
export const memoryRouteAllowed = (recommended: boolean) =>
  recommended ? emailVerified : mexericaAiAllowed(config.mexericaAiGateway.allowedUsers)

export async function memoryModelOptions(userId: string) {
  if (!config.mexericaAiGateway.enabled) return []
  const catalog = memoryModelCatalog()
  const allowed = new Map<boolean, boolean>()

  for (const recommended of new Set(catalog.map((row) => row.recommended)))
    allowed.set(recommended, await memoryRouteAllowed(recommended)(userId))

  return catalog.filter(({ recommended }) => allowed.get(recommended))
}

/** Off with the server's switch, like the model Mexerica offers. */
export const memoryConnections = async (owner: Owner) =>
  config.mexericaAiGateway.enabled && memoryModelCatalog().length ? ownConnections(owner) : []
