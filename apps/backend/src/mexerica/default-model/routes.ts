import { Hono } from 'hono'
import { z } from 'zod'

import { requireRuntimeInstance } from '@/lib/claude-code-preview/runtime-catalog'
import { runtimeModelCatalog } from '@/lib/claude-code-preview/runtime-models'
import { offeredSessionConfig } from '@/lib/claude-code-preview/session-config-catalog'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { confirmDefaultModelRead, readTeamDefaultModel, saveTeamDefaultModel } from './store'

import type { TeamDefaultModel } from './store'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

/** Announced in the Bots capabilities: an app shows the setting only when the server has it. */
export const defaultModelCapabilities = () => ({ teamDefaultModel: 2 })

const getSchema = z.object({
  version: z.literal('2').optional(),
  catalog: z.string().min(1).max(200).optional(),
})

const putSchema = z
  .object({
    version: z.literal(2).optional(),
    defaultModel: z
      .object({ runtimeId: z.string().min(1).max(200), model: z.string().min(1).max(300) })
      .strict()
      .nullable(),
  })
  .strict()

/** Whether the connection is the team's and offers the model to `userId`. */
async function offers(teamId: string, { runtimeId, model }: TeamDefaultModel, userId: string) {
  await requireRuntimeInstance(teamId, runtimeId, userId)
  const { options } = await offeredSessionConfig(
    (pick) => runtimeModelCatalog(teamId, runtimeId, pick, userId),
    { model },
    true,
  )

  return options.some((option) => option.kind === 'model' && option.currentValue === model)
}

export type DefaultModelDeps = {
  read: typeof readTeamDefaultModel
  save: typeof saveTeamDefaultModel
  offers: typeof offers
  catalog: (
    teamId: string,
    runtimeId: string,
    userId: string,
  ) => ReturnType<typeof offeredSessionConfig>
  confirmRuntime: (teamId: string, runtimeId: string, userId: string) => Promise<void>
  confirmRead: typeof confirmDefaultModelRead
}

const live: DefaultModelDeps = {
  read: readTeamDefaultModel,
  save: saveTeamDefaultModel,
  offers,
  catalog: (teamId, runtimeId, userId) =>
    offeredSessionConfig((model) => runtimeModelCatalog(teamId, runtimeId, model, userId), {}),
  confirmRuntime: async (teamId, runtimeId, userId) => {
    await requireRuntimeInstance(teamId, runtimeId, userId)
  },
  confirmRead: confirmDefaultModelRead,
}

/**
 * The model a new Bot starts with when nobody picks one. Any member reads it; a team
 * administrator, signed in as a person, sets it to a model the connection offers.
 */
export function createDefaultModelRoutes(deps: DefaultModelDeps = live) {
  return new Hono<{ Variables: TeamAuthVariables }>()
    .get('/', zv('query', getSchema), async (c) => {
      const teamId = c.get('teamId')
      const userId = c.get('userId')
      const sessionId = c.get('sessionId')
      const { version, catalog } = c.req.valid('query')
      const limited = c.get('cliToken') || c.get('agentRun')

      if ((!limited && !sessionId) || (limited && (version || catalog)))
        throw new AppError(403, 'forbidden', 'A personal session is required')
      const actor = { userId, sessionId, signal: c.req.raw.signal }

      if (catalog) {
        const { options, reason } = await deps.catalog(teamId, catalog, userId)

        await deps.confirmRuntime(teamId, catalog, userId)
        await deps.confirmRead(teamId, actor)

        return c.json({ version: 2, status: 'dormant', options, reason })
      }
      const defaultModel = await deps.read(teamId)

      await deps.confirmRead(teamId, actor)

      return c.json({ defaultModel, ...(version ? { version: 2 } : {}) })
    })
    .put('/', zv('json', putSchema), async (c) => {
      const sessionId = c.get('sessionId')

      if (c.get('cliToken') || c.get('agentRun') || !sessionId)
        throw new AppError(403, 'forbidden', 'Only a signed-in person can set the default model')
      if (c.get('teamRole') !== 'ADMINISTRATOR')
        throw new AppError(403, 'forbidden', 'Requires one of: ADMINISTRATOR')
      const teamId = c.get('teamId')
      const userId = c.get('userId')
      const { defaultModel } = c.req.valid('json')

      if (defaultModel && !(await deps.offers(teamId, defaultModel, userId)))
        throw new AppError(400, 'model_not_offered', 'This connection does not offer that model.')
      if (defaultModel) await deps.confirmRuntime(teamId, defaultModel.runtimeId, userId)
      const actor = { userId, sessionId, signal: c.req.raw.signal }

      await deps.save(teamId, defaultModel, actor)
      await deps.confirmRead(teamId, actor)

      return c.json({ defaultModel })
    })
}

export const teamDefaultModelRoutes = createDefaultModelRoutes()
