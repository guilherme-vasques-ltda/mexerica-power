import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { GUIDE_MAX, guideForBerga, guideText } from './guide'
import { readGuides, saveGuide } from './store'

import type { DelegationGuideForBerga, GuideScope } from './guide'
import type { GuideOwner } from './store'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

export type DelegationGuideDeps = {
  enabled: () => boolean
  read: typeof readGuides
  save: typeof saveGuide
}

const live: DelegationGuideDeps = {
  enabled: () => config.mexericaBergaAutopilot.delegationGuideEnabled,
  read: readGuides,
  save: saveGuide,
}

/** Announced in Berga's capabilities: an app shows the page only when the server has it. */
export const delegationGuideCapabilities = (deps: Pick<DelegationGuideDeps, 'enabled'> = live) =>
  deps.enabled() ? { delegationGuide: 1 } : {}

/** What Berga's overview carries, or nothing while the guide is off on this server. */
export async function delegationGuideForBerga(
  owner: GuideOwner,
  deps: Pick<DelegationGuideDeps, 'enabled' | 'read'> = live,
): Promise<DelegationGuideForBerga | null> {
  return deps.enabled() ? guideForBerga(await deps.read(owner)) : null
}

type TeamContext = Context<{ Variables: TeamAuthVariables }>

const scope = zv('param', z.object({ scope: z.enum(['team', 'personal']) }))
const body = zv('json', z.object({ text: guideText }).strict())

/**
 * Any member reads both guides; a team administrator, signed in as a person, changes the
 * team's, and each person their own. Deleting one restores the default.
 */
export function createDelegationGuideRoutes(deps: DelegationGuideDeps = live) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()
  const owner = (c: TeamContext) => ({ teamId: c.get('teamId'), userId: c.get('userId') })
  const view = async (c: TeamContext) => ({
    ...(await deps.read(owner(c))),
    canEditTeam: c.get('teamRole') === 'ADMINISTRATOR',
    maxLength: GUIDE_MAX,
  })
  const write = async (c: TeamContext, which: GuideScope, text: string | null) => {
    if (c.get('cliToken') || c.get('agentRun'))
      throw new AppError(403, 'forbidden', 'Only a signed-in person can change the guide')
    if (which === 'team' && c.get('teamRole') !== 'ADMINISTRATOR')
      throw new AppError(403, 'forbidden', 'Requires one of: ADMINISTRATOR')
    await deps.save(owner(c), which, text)

    return c.json(await view(c))
  }

  app.use('*', async (_c, next) => {
    if (!deps.enabled()) throw new AppError(404, 'not_found', 'Not found')
    await next()
  })
  app.get('/', async (c) => c.json(await view(c)))
  app.put('/:scope', scope, body, (c) =>
    write(c, c.req.valid('param').scope, c.req.valid('json').text),
  )
  app.delete('/:scope', scope, (c) => write(c, c.req.valid('param').scope, null))

  return app
}
