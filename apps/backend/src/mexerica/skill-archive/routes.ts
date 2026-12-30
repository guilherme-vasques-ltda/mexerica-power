// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { appSessionGate } from '@/mexerica/skill-packs/scope-gates'

import { changeSkillArchive, confirmedSkillArchiveChanges, MAX_SKILL_ARCHIVE_BATCH } from './state'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context, MiddlewareHandler } from 'hono'

type Variables = TeamAuthVariables & { requestId?: string }
type VariablesEnv = { Variables: Variables }

const name = z
  .string()
  .max(1024)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u)
const operation = z.object({ archived: z.boolean(), mutationId: z.string().uuid() })
const change = operation.extend({
  targets: z
    .array(
      z.object({
        name,
        version: z
          .string()
          .max(60)
          .regex(/^\d+:[0-9a-f-]*$/u),
      }),
    )
    .min(1)
    .max(MAX_SKILL_ARCHIVE_BATCH),
})
const read = operation.extend({
  names: z.array(name).min(1).max(MAX_SKILL_ARCHIVE_BATCH),
})

export function createSkillArchiveRoutes(
  resolveScope: (c: Context<VariablesEnv>) => string,
  requireRole: MiddlewareHandler<VariablesEnv>,
) {
  const routes = new Hono<VariablesEnv>()

  routes.use('*', requireRole, appSessionGate('the skills archive'), async (c, next) => {
    if (!config.mexericaSkillArchive) throw new AppError(404, 'route_not_found', 'Unavailable')
    c.header('Cache-Control', 'private, no-store')
    await next()
  })
  routes.post('/', zv('json', change), async (c) => {
    const { archived, mutationId, targets } = c.req.valid('json')

    return c.json({
      results: await changeSkillArchive(
        resolveScope(c),
        targets,
        archived,
        mutationId,
        c.get('userId'),
      ),
    })
  })
  routes.post('/status', zv('json', read), async (c) => {
    const { archived, mutationId, names } = c.req.valid('json')

    return c.json({
      confirmed: await confirmedSkillArchiveChanges(
        resolveScope(c),
        names,
        mutationId,
        archived,
        c.get('userId'),
      ),
    })
  })

  return routes
}
