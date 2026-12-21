import { Hono } from 'hono'
import { z } from 'zod'

import { requireRuntimeInstance } from '@/lib/claude-code-preview/runtime-catalog'
import { runtimeModelCatalog } from '@/lib/claude-code-preview/runtime-models'
import { offeredSessionConfig } from '@/lib/claude-code-preview/session-config-catalog'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity/teams'
import { zv } from '@/lib/validate'

import { readTeamDefaultModel, saveTeamDefaultModel } from './store'

import type { TeamDefaultModel } from './store'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

/** Announced in the Bots capabilities: an app shows the setting only when the server has it. */
export const defaultModelCapabilities = () => ({ teamDefaultModel: 1 })

const putSchema = z
  .object({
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
  stillAdmin: (userId: string, teamId: string) => Promise<boolean>
}

const live: DefaultModelDeps = {
  read: readTeamDefaultModel,
  save: saveTeamDefaultModel,
  offers,
  stillAdmin: async (userId, teamId) =>
    (await getTeamMembership(userId, teamId))?.role === 'ADMINISTRATOR',
}

/**
 * The model a new Bot starts with when nobody picks one. Any member reads it; a team
 * administrator, signed in as a person, sets it to a model the connection offers.
 */
export function createDefaultModelRoutes(deps: DefaultModelDeps = live) {
  return new Hono<{ Variables: TeamAuthVariables }>()
    .get('/', async (c) => c.json({ defaultModel: await deps.read(c.get('teamId')) }))
    .put('/', zv('json', putSchema), async (c) => {
      if (c.get('cliToken') || c.get('agentRun'))
        throw new AppError(403, 'forbidden', 'Only a signed-in person can set the default model')
      if (c.get('teamRole') !== 'ADMINISTRATOR')
        throw new AppError(403, 'forbidden', 'Requires one of: ADMINISTRATOR')
      const teamId = c.get('teamId')
      const userId = c.get('userId')
      const { defaultModel } = c.req.valid('json')

      if (defaultModel && !(await deps.offers(teamId, defaultModel, userId)))
        throw new AppError(400, 'model_not_offered', 'This connection does not offer that model.')
      if (!(await deps.stillAdmin(userId, teamId)))
        throw new AppError(403, 'forbidden', 'Requires one of: ADMINISTRATOR')
      await deps.save(teamId, defaultModel)

      return c.json({ defaultModel })
    })
}

export const teamDefaultModelRoutes = createDefaultModelRoutes()
