// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { listRuntimeInstances, listRuntimeQuotas } from '@/lib/claude-code-preview/runtime-catalog'
import { withBoxCredit } from '@/lib/claude-code-preview/runtime-quota-credit'
import {
  listRuntimeQuotaHistory,
  QUOTA_HISTORY_RANGES,
} from '@/lib/claude-code-preview/runtime-quota-history'
import { openRouterReadings } from '@/lib/claude-code-preview/runtime-quota-openrouter-source'
import { zv } from '@/lib/validate'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { Hono } from 'hono'

/** Provider usage for every agent in the team, each read by the agent that
 *  holds its own credential. */
export function registerRuntimeQuotaRoutes(
  teamScoped: Hono<{ Variables: TeamAuthVariables }>,
  listInstances = listRuntimeInstances,
) {
  teamScoped.get('/agent-runtimes/quota', async (c) => {
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    // With the user, so their own computers' agents are in the list at all; with their Mexerica
    // Engine profiles only for a client that asks, as the runtime list does.
    const instances = await listInstances(teamId, userId, c.req.query('mexericaEngine') === '1')
    // The viewer's own OpenRouter keys, as their computers read them: shown here only, like a
    // Box's free credit, never a reason to move a conversation or call a Bot offline.
    const sources = await openRouterReadings(userId, instances)

    // A Box's free credit is shown here only: it is no reason to move a conversation or
    // call its Bot offline, since the Box's OpenCode can sign in to another provider.
    const quotas = await withBoxCredit(await listRuntimeQuotas(instances, sources), instances)

    c.header('Cache-Control', 'private, no-store')

    return c.json({ quotas })
  })
  // Only the agents this caller can list, so the history shows nothing the
  // live readings above would not.
  teamScoped.get(
    '/agent-runtimes/quota/history',
    zv(
      'query',
      z.object({
        range: z
          .enum(Object.keys(QUOTA_HISTORY_RANGES) as [keyof typeof QUOTA_HISTORY_RANGES])
          .default('1d'),
      }),
    ),
    async (c) => {
      const instances = await listInstances(c.get('teamId'), c.get('userId'))

      return c.json({
        series: await listRuntimeQuotaHistory(
          instances.map((instance) => instance.id),
          c.req.valid('query').range,
        ),
      })
    },
  )
}
