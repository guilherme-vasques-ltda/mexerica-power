import { Hono } from 'hono'

import { routineCatalogHandler } from '@/mexerica/bot-packages/routine-catalog'

let catalog: Hono | undefined

export function routineCatalogForAgent(authorization: string, teamId: string, locale: string) {
  return routineCatalogHandler(async ({ path, method, body }) => {
    if (!catalog) {
      const { teamsRoutes } = await import('../teams')

      catalog ??= new Hono().route('/teams', teamsRoutes)
    }

    return catalog.request(`/teams/${encodeURIComponent(teamId)}/composio-catalog-actions${path}`, {
      method,
      headers: {
        Authorization: authorization,
        'Content-Type': 'application/json',
        'X-Atlas-Locale': locale,
      },
      body,
    })
  })
}
