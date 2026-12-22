// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import { answerProposal, openProposal } from './proposals'
import { change, changeMethod, listMethods } from './service'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

const answer = z.object({ revision: z.number().int().positive(), accept: z.boolean() }).strict()

async function person(c: Context<{ Variables: AuthVariables }>) {
  if (
    !c.get('sessionId') ||
    c.get('cliToken') ||
    c.get('agentRun') ||
    c.get('previewConversationOwnerUserId')
  )
    throw new AppError(403, 'session_required', 'Sign in to the app')
  const teamId = await resolveVerifiedTeamId(c, c.req.query('teamId'))

  if (!teamId) throw new AppError(403, 'forbidden', 'Team membership required')
  c.header('Cache-Control', 'private, no-store')

  return { userId: c.get('userId'), teamId: teamId.toLowerCase() }
}

export function createMethodRoutes() {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.get('/memory-methods', async (c) => c.json(await listMethods(await person(c))))
  app.post('/memory-methods', async (c) => {
    const owner = await person(c)
    const cmd = change.safeParse(await c.req.json().catch(() => null))

    if (!cmd.success) throw new AppError(400, 'invalid_request', 'Invalid method change')
    await changeMethod(owner, cmd.data)

    return c.json(await listMethods(owner))
  })
  app.get('/method-proposals/:sessionId', async (c) =>
    c.json({ proposal: await openProposal(await person(c), c.req.param('sessionId')) }),
  )
  app.post('/method-proposals/:id/answer', async (c) => {
    const owner = await person(c)
    const body = answer.safeParse(await c.req.json().catch(() => null))

    if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid answer')
    const { revision, accept } = body.data

    return c.json(await answerProposal(owner, c.req.param('id'), revision, accept))
  })

  return app
}
