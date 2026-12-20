import { Hono } from 'hono'
import { z } from 'zod'

import { requireRuntimeInstance } from '@/lib/claude-code-preview/runtime-catalog'
import { runtimeModelCatalog } from '@/lib/claude-code-preview/runtime-models'
import { offeredSessionConfig } from '@/lib/claude-code-preview/session-config-catalog'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { assertGeneralRuntime } from '../engine/placement'

import { readFallbackSettings, saveFallbackSettings } from './store'

import type { FallbackModel } from './store'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { MiddlewareHandler } from 'hono'

export const fallbackModelsCapabilities = () => ({ equivalentFallbackModels: 1 })

const modelSchema = z
  .object({ runtimeId: z.string().min(1).max(200), model: z.string().min(1).max(300) })
  .strict()
const patchSchema = z.union([
  z.object({ enabled: z.boolean() }).strict(),
  z.object({ models: z.array(modelSchema).max(12) }).strict(),
])

async function offers(teamId: string, userId: string, { runtimeId, model }: FallbackModel) {
  const instance = await requireRuntimeInstance(teamId, runtimeId, userId)

  assertGeneralRuntime(instance.provider, runtimeId)
  const { kept } = await offeredSessionConfig(
    (selection) => runtimeModelCatalog(teamId, runtimeId, selection, userId),
    { model },
    true,
  )

  return kept.model === model
}

const live = { read: readFallbackSettings, save: saveFallbackSettings, offers }

export function createFallbackSettingsRoutes(
  administrator: MiddlewareHandler<{ Variables: TeamAuthVariables }>,
  deps: typeof live = live,
) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.use('/', administrator, async (c, next) => {
    if (c.get('cliToken') || c.get('agentRun'))
      throw new AppError(403, 'forbidden', 'Only a signed-in person can manage equivalent models.')
    await next()
  })
  app.get('/', async (c) => c.json(await deps.read(c.get('teamId'))))
  app.put('/', zv('json', patchSchema), async (c) => {
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    const patch = c.req.valid('json')

    if ('models' in patch) {
      const ids = new Set(patch.models.map(({ runtimeId }) => runtimeId))

      if (ids.size !== patch.models.length || ids.size === 1)
        throw new AppError(
          400,
          'invalid_request',
          'Choose one model per connection, from at least two connections.',
        )
      if (ids.size) {
        const { models } = await deps.read(teamId)
        const previous = new Map(models.map(({ runtimeId, model }) => [runtimeId, model]))
        const changed = patch.models.filter(
          ({ runtimeId, model }) => previous.get(runtimeId) !== model,
        )
        const checks = await Promise.all(
          changed.map((pick) => deps.offers(teamId, userId, pick).catch(() => false)),
        )

        if (checks.includes(false))
          throw new AppError(
            400,
            'model_not_offered',
            'A connection no longer offers the chosen model.',
          )
      }
    }

    return c.json(await deps.save(teamId, patch))
  })

  return app
}
