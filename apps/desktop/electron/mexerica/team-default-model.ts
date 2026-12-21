import { call } from '../atlas/client'
import { atlasErrorInfo } from '../atlas/error'

const path = (teamId: string) => `/teams/${encodeURIComponent(teamId)}/default-model`

/** The team's default model for new Bots; null when this server does not have the setting. */
export async function readTeamDefaultModel(teamId: string): Promise<unknown> {
  const features = await call<{ teamDefaultModel?: unknown } | null>(
    'GET',
    '/agent/bots/capabilities',
    undefined,
    { timeoutMs: 5000 },
  ).catch((error: unknown) => {
    const { code, message } = atlasErrorInfo(error)

    if (code === 'route_not_found' || message === '404 Not Found' || message === 'HTTP 404')
      return null
    throw error
  })

  if (!features?.teamDefaultModel) return null

  return call('GET', path(teamId))
}

export function saveTeamDefaultModel(teamId: string, defaultModel: unknown): Promise<unknown> {
  return call('PUT', path(teamId), { defaultModel }, { retry: false })
}
