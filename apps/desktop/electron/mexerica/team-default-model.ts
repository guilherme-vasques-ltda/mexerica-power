import { call } from '../atlas/client'

const path = (teamId: string) => `/teams/${encodeURIComponent(teamId)}/default-model`

/** The team's default model for new Bots; null when this server does not have the setting. */
export async function readTeamDefaultModel(teamId: string): Promise<unknown> {
  const features = await call<{ teamDefaultModel?: unknown } | null>(
    'GET',
    '/agent/bots/capabilities',
    undefined,
    { timeoutMs: 5000 },
  ).catch(() => null)

  if (!features?.teamDefaultModel) return null

  return call('GET', path(teamId))
}

export function saveTeamDefaultModel(teamId: string, defaultModel: unknown): Promise<unknown> {
  return call('PUT', path(teamId), { defaultModel }, { retry: false })
}
