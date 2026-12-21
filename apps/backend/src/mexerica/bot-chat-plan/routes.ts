// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The Bot's checklist in the viewer's private 1:1 chat, mounted under /agent: one read, steps only.
import { Hono } from 'hono'

import { getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { channelOrNotFound } from '@/routes/agent/channel-or-not-found'
import { readTeamIdCandidate, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import { botChatPlan } from './plan'

import type { AgentConversation } from '@/lib/agent/db'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

type Deps = {
  resolveTeam: (c: Context<{ Variables: AuthVariables }>) => Promise<string | undefined>
  readable: (sessionId: string, userId: string, teamId: string) => Promise<AgentConversation | null>
  plan: typeof botChatPlan
}

const live: Deps = {
  resolveTeam: (c) => resolveVerifiedTeamId(c, readTeamIdCandidate(c)),
  readable: getReadableConversation,
  plan: botChatPlan,
}

export function createBotChatPlanRoutes(deps: Deps = live) {
  const routes = new Hono<{ Variables: AuthVariables }>()

  routes.get('/conversations/:sessionId/bot-plan', async (c) => {
    // Only the signed-in owner reads it: a Bot's, an agent's or a script's token never does.
    if (c.get('cliToken') || c.get('agentRun'))
      throw new AppError(403, 'forbidden', 'Only the chat owner reads the Bot checklist')
    const userId = c.get('userId')
    const teamId = await deps.resolveTeam(c)

    if (!teamId) throw new AppError(403, 'forbidden', 'Workspace membership is required')
    const chat = channelOrNotFound(await deps.readable(c.req.param('sessionId'), userId, teamId))

    c.header('Cache-Control', 'no-store')

    return c.json({ plan: await deps.plan(chat, userId) })
  })

  return routes
}
