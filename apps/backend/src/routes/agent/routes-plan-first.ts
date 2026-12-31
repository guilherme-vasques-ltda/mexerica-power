import { z } from 'zod'

import { agentConversations } from '@/lib/agent/db'
import { hasPendingUserMessages } from '@/lib/agent/pending-messages'
import { AppError } from '@/lib/errors'
import { fromSignedInApp } from '@/mexerica/owner-typed'
import { abandonPlan, approvePlan } from '@/mexerica/plan-first/stages'

import { claimAgentRunForSession } from './run-registry'
import { agent } from './router'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

const body = z
  .object({ decision: z.enum(['approve', 'abandon']), version: z.number().int().positive() })
  .strict()

async function ownConversation(c: Context<{ Variables: AuthVariables }>) {
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const found =
    teamId &&
    (await agentConversations().findOne({
      sessionId: c.req.param('sessionId'),
      userId: c.get('userId'),
      teamId,
    }))

  if (!found) throw new AppError(404, 'not_found', 'Conversation not found')

  return { ...found, teamId }
}

agent.get('/conversations/:sessionId/mexerica-plan-first', async (c) => {
  const { mexericaPlanFirst: plan } = await ownConversation(c)

  c.header('Cache-Control', 'no-store')

  return c.json({ plan: plan ? { stage: plan.stage, version: plan.version } : null })
})

// Only the person, signed in to the app: no Agent, token or automation approves a plan.
agent.post('/conversations/:sessionId/mexerica-plan-first', async (c) => {
  if (!fromSignedInApp(c))
    throw new AppError(403, 'forbidden', 'Only the person can decide on the plan, in the app')
  const parsed = body.safeParse(await c.req.json().catch(() => null))

  if (!parsed.success) throw new AppError(400, 'invalid_request', 'Invalid decision')
  const { decision, version } = parsed.data
  const conversation = await ownConversation(c)
  const { sessionId, teamId, userId } = conversation
  // No turn runs while the lock is opened.
  const release = await claimAgentRunForSession(userId, sessionId)

  if (!release) throw new AppError(409, 'plan_first_busy', 'The Agent is still working on the plan')
  try {
    // What waits in the queue is read with the plan still closed, and may change it.
    if (decision === 'approve' && (await hasPendingUserMessages(userId, sessionId)))
      throw new AppError(409, 'plan_first_busy', 'A message is still waiting for the Agent')
    if (decision === 'approve') await approvePlan(conversation, version)
    else await abandonPlan({ sessionId, teamId, userId }, version)
  } finally {
    release()
  }

  return c.json({ stage: decision === 'approve' ? 'approved' : 'abandoned', version })
})
