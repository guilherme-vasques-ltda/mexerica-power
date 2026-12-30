import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { absent } from '@/mexerica/shared-tasks/access'
import { agentCallerOf } from '@/mexerica/trigger-guard'

import { changePersonQuestion, personQuestionCommand } from './person-question'
import { run } from './route-schemas'

import type { TeamAuthVariables } from '@/mexerica/projects/route-env'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

export function personQuestionSession(c: Context<Env>) {
  return c.get('cliToken') ||
    c.get('previewConversationOwnerUserId') ||
    agentCallerOf(c).agentCaller
    ? undefined
    : c.get('sessionId')
}

export function personQuestionRoutes(on: () => boolean, now: () => Date) {
  const app = new Hono<Env>()

  app.post(
    '/:projectId/workflows/runs/:runId/person-question',
    run,
    zv('json', personQuestionCommand),
    async (c) => {
      if (!on()) throw absent()
      const sessionId = personQuestionSession(c)

      if (!sessionId)
        throw new AppError(403, 'session_required', 'Sign in to the app to use workflow questions')
      await changePersonQuestion(
        {
          teamId: new ObjectId(c.get('teamId')),
          userId: new ObjectId(c.get('userId')),
          sessionId,
        },
        c.req.valid('param'),
        c.req.valid('json'),
        now(),
      )

      return c.body(null, 204)
    },
  )

  return app
}
