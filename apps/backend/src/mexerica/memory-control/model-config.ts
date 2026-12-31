import { z } from 'zod'

import { config } from '@/config'

import { mexericaAiAllowed } from '../ai-gateway-account'

export const memoryEfforts = ['default', 'low', 'medium', 'high'] as const
export const memoryModelSelection = z
  .object({ routeId: z.string().min(1).max(100), effort: z.enum(memoryEfforts) })
  .strict()
export type MemoryModelSelection = z.infer<typeof memoryModelSelection>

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

export function selectMemoryModel(
  selection: MemoryModelSelection | null | undefined,
  catalog = memoryModelCatalog(),
) {
  if (selection === null) return
  const model = selection
    ? catalog.find(({ id }) => id === selection.routeId)
    : catalog.find(({ recommended }) => recommended)

  const effort = selection?.effort ?? 'low'

  if (model?.efforts.includes(effort)) return { ...model, effort }
}

export async function memoryModelOptions(userId: string) {
  const gateway = config.mexericaAiGateway

  if (!gateway.enabled || !memoryModelCatalog().length) return []
  if (!(await mexericaAiAllowed(gateway.allowedUsers)(userId))) return []

  return memoryModelCatalog()
}
