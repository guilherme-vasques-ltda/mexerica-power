// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'

import { AppError } from '@/lib/errors'
import {
  cancelGroupQuestion,
  listGroupQuestions,
  questionEnabled,
  questionRequest,
  scheduleQuestion,
} from '@/mexerica/group-questions/schedule'

import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

import type { Reminder } from '@/lib/agent/reminders'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

type Route = Context<{ Variables: AuthVariables }>

const scheduledGroupQuestions = new Hono<{ Variables: AuthVariables }>()

function requireQuestionSignIn(c: Route) {
  if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun'))
    throw new AppError(403, 'forbidden', 'Sign in to schedule questions')
}

async function groupScope(c: Route, sessionId: string, bodyTeamId?: string) {
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, bodyTeamId))

  if (!teamId) throw new AppError(404, 'not_found', 'Group unavailable')

  return { teamId, sessionId, userId: c.get('userId') }
}

const present = (row: Reminder) => ({
  id: row._id.toHexString(),
  agentId: row.groupQuestion?.agentId,
  text: row.text,
  dueAt: row.dueAt.toISOString(),
  timeZone: row.timeZone,
  status: row.status,
  canCancel: row.status === 'pending' && row.attempts === 0,
  ...(row.failureReason ? { reason: row.failureReason } : {}),
})

scheduledGroupQuestions.get('/conversations/:sessionId/scheduled-questions', async (c) => {
  requireQuestionSignIn(c)
  const scope = await groupScope(c, c.req.param('sessionId'))

  return c.json({
    enabled: questionEnabled(),
    questions: (await listGroupQuestions(scope)).map(present),
  })
})

scheduledGroupQuestions.post('/conversations/:sessionId/scheduled-questions', async (c) => {
  requireQuestionSignIn(c)
  if (!questionEnabled()) throw new AppError(404, 'not_found', 'Scheduling is unavailable')
  const body = questionRequest.safeParse(await c.req.json().catch(() => null))

  if (!body.success)
    throw new AppError(400, 'invalid_request', 'Check the agent, question and time')
  const scope = await groupScope(c, c.req.param('sessionId'), body.data.teamId)

  return c.json(present(await scheduleQuestion(scope, body.data)), 201)
})

scheduledGroupQuestions.delete(
  '/conversations/:sessionId/scheduled-questions/:questionId',
  async (c) => {
    requireQuestionSignIn(c)
    const scope = await groupScope(c, c.req.param('sessionId'))

    return c.json(present(await cancelGroupQuestion(scope, c.req.param('questionId'))))
  },
)

export { scheduledGroupQuestions }
