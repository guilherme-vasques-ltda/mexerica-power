import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { getAgentCredentialAccess } from '@/routes/agent-sessions/shared'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { AgentVars } from '@/routes/agent-sessions/shared'

type Provider = 'canva' | 'figma' | 'supabase' | 'trello' | 'vercel'

type ComposioVars = AgentVars &
  TeamAuthVariables &
  Record<`${Provider}IntegrationId`, string> &
  Record<`${Provider}Binding`, { composioAccountId: string; composioUserId: string }>

/** The session's selection check and `POST /execute` for one Composio connector.
 * Mount it after the connector's own binding and member gates. */
export function composioExecuteRoutes(
  provider: Provider,
  execute: (
    accountId: string,
    userId: string,
    tool: string,
    args: Record<string, unknown>,
  ) => Promise<object>,
) {
  const routes = new Hono<{ Variables: ComposioVars }>()
  const label = provider.charAt(0).toUpperCase() + provider.slice(1)

  routes.use('*', async (c, next) => {
    const access = await getAgentCredentialAccess(c.get('agent'), c.get('teamId'))

    if (!access[`${provider}IntegrationIds`]?.includes(c.get(`${provider}IntegrationId`))) {
      throw new AppError(
        403,
        `${provider}_agent_access_denied`,
        `This ${label} account is not selected for this session`,
      )
    }
    await next()
  })
  routes.post(
    '/execute',
    zv(
      'json',
      z
        .object({
          tool: z.string().max(100),
          arguments: z.record(z.string(), z.unknown()).default({}),
        })
        .strict(),
    ),
    async (c) => {
      const binding = c.get(`${provider}Binding`)
      const body = c.req.valid('json')

      c.header('Cache-Control', 'no-store, private')

      return c.json(
        await execute(binding.composioAccountId, binding.composioUserId, body.tool, body.arguments),
      )
    },
  )

  return routes
}
