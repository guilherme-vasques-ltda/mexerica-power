import { AppError } from '@/lib/errors'
import { readTeamIdCandidate } from '@/routes/agent/team-scope'

import { readVoiceRequests, removeVoiceRequests } from './call-requests'
import { defaultRelayDeps } from './relay-deps'

import type { AuthContext } from './relay-deps'
import type { VoiceApp } from '../routes'

async function authorized(c: AuthContext) {
  const sessionId = c.req.param('sessionId')

  if (!sessionId || sessionId.length > 200)
    throw new AppError(404, 'not_found', 'Conversation not found')
  const { teamId, projectId } = await defaultRelayDeps
    .conversation(c, sessionId)
    .catch((error: unknown) => {
      if (error instanceof AppError && error.status === 403)
        throw new AppError(404, 'not_found', 'Conversation not found')
      throw error
    })
  const expectedTeam = readTeamIdCandidate(c)

  if (expectedTeam && teamId !== expectedTeam)
    throw new AppError(404, 'not_found', 'Conversation not found')

  return { sessionId, teamId, projectId, userId: c.get('userId') }
}

/** Only the signer who owns this conversation may read or remove the receipts. */
export function mountVoiceRequestRoutes(app: VoiceApp, enabled: () => boolean, now: () => Date) {
  app.get('/relay/requests/:sessionId', async (c) => {
    if (!enabled()) throw new AppError(404, 'not_found', 'Voice requests are not available')
    const scope = await authorized(c)
    const requests = await readVoiceRequests(scope, now())
    const current = await authorized(c)

    if (current.projectId !== scope.projectId || current.teamId !== scope.teamId)
      throw new AppError(404, 'not_found', 'Conversation not found')

    return c.json({ requests })
  })
  app.delete('/relay/requests/:sessionId', async (c) => {
    await removeVoiceRequests(await authorized(c))

    return c.body(null, 204)
  })
}
