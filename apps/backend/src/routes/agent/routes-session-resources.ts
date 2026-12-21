import { z } from 'zod'

import { recheckLinkedResources } from '@/lib/agent/resource-recheck'
import { resourceConversation, unlinkSessionResource } from '@/lib/agent/session-resources'
import { sessionResources } from '@/lib/agent/session-thread-resources'
import { AppError } from '@/lib/errors'
import { withPrWatchDefaults } from '@/mexerica/pr-watch/policy'
import { setPrWatchEnabled } from '@/mexerica/pr-watch/store'

import { agent } from './router'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

const watchBody = z.object({ enabled: z.boolean() }).strict()

agent.get('/conversations/:sessionId/resources', async (c) => {
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId) throw new AppError(400, 'team_required', 'A team is required')
  const conversation = await resourceConversation({
    userId: c.get('userId'),
    teamId,
    sessionId: c.req.param('sessionId'),
  })

  // The open conversation polls this, so its chips catch up with changes no webhook
  // delivered; the stored state is answered now and the next poll sees the update.
  void recheckLinkedResources(conversation).catch(() => null)

  return c.json({
    resources: withPrWatchDefaults(await sessionResources(conversation)),
    canManage:
      !conversation.botTopicOf &&
      !conversation.archivedAt &&
      conversation.userId === c.get('userId'),
  })
})

agent.delete('/conversations/:sessionId/resources/:resourceId', async (c) => {
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId) throw new AppError(400, 'team_required', 'A team is required')

  return c.json(
    await unlinkSessionResource(
      { userId: c.get('userId'), teamId, sessionId: c.req.param('sessionId') },
      c.req.param('resourceId'),
    ),
  )
})

agent.patch('/conversations/:sessionId/resources/:resourceId/watch', async (c) => {
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId) throw new AppError(400, 'team_required', 'A team is required')
  const body = watchBody.safeParse(await c.req.json().catch(() => null))

  if (!body.success) throw new AppError(400, 'invalid_request', 'enabled must be a boolean')

  return c.json({
    resource: await setPrWatchEnabled(
      { userId: c.get('userId'), teamId, sessionId: c.req.param('sessionId') },
      c.req.param('resourceId'),
      body.data.enabled,
    ),
  })
})
