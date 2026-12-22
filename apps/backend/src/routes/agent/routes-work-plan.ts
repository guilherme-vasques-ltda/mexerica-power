// The last checklist an agent reported in a conversation, read apart from its messages: a reader
// needs neither the turn's stream nor the page that holds it. Whoever may read the conversation's messages may read this, and nobody else.
import { Hono } from 'hono'

import { getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { latestWorkPlan } from '@/mexerica/work-plan/latest'

import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

import type { AgentConversation } from '@/lib/agent/db'
import type { WorkPlan } from '@/mexerica/work-plan/latest'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

type Deps = {
  resolveTeam: (c: Context<{ Variables: AuthVariables }>) => Promise<string | undefined>
  readable: (
    sessionId: string,
    userId: string,
    teamId?: string,
  ) => Promise<Pick<AgentConversation, 'sessionId' | 'userId'> | null>
  latest: (chat: Pick<AgentConversation, 'sessionId' | 'userId'>) => Promise<WorkPlan | null>
}

const live: Deps = {
  resolveTeam: (c) => resolveVerifiedTeamId(c, readTeamIdCandidate(c)),
  readable: getReadableConversation,
  latest: (chat) => latestWorkPlan(chat),
}

export function createWorkPlanRoutes(deps: Deps = live) {
  const routes = new Hono<{ Variables: AuthVariables }>()

  routes.get('/conversations/:sessionId/work-plan', async (c) => {
    const teamId = await deps.resolveTeam(c)
    const chat = await deps.readable(c.req.param('sessionId'), c.get('userId'), teamId)

    if (!chat) throw new AppError(404, 'not_found', 'Conversation not found')
    c.header('Cache-Control', 'no-store')

    return c.json({ plan: await deps.latest(chat) })
  })

  return routes
}
