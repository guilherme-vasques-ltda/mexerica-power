// The conversation of a shared project (MEP-2716), under the project routes: only a person typing
// or reading in the signed-in app. No agent, automation or token gets here, and the sender is the
// session's person.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { fromSignedInApp } from '@/mexerica/owner-typed'

import { MAX_PROJECT_AGENTS } from '../agents/members'
import { PROJECT_ID } from '../schema'

import { readTalk } from './read'
import { talkRunDeps } from './run'
import { sendToTalk } from './send'

import type { TalkScope } from './access'
import type { TalkRunDeps } from './run'
import type { TeamAuthVariables } from '../route-env'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

const id = z.string().min(1).max(128)
const project = zv('param', z.object({ projectId: z.string().regex(PROJECT_ID) }))
const message = zv(
  'json',
  z
    .object({
      messageId: z.string().regex(/^[\w-]{1,64}$/u),
      text: z.string().trim().min(1).max(20_000),
      // The project's own Agent is `project`; none leaves a message for the people.
      agentIds: z.array(id).max(MAX_PROJECT_AGENTS + 1),
      noFiles: z.boolean().optional(),
    })
    .strict(),
)

export function createProjectTalkRoutes(on: () => boolean, deps: TalkRunDeps = talkRunDeps) {
  const app = new Hono<Env>()
  const person = (c: Context<Env>, projectId: string): TalkScope => {
    if (!on()) throw new AppError(404, 'not_found', 'Not found')
    if (!fromSignedInApp(c))
      throw new AppError(403, 'project_people_only', 'Projects are managed by people')

    return { teamId: c.get('teamId'), userId: c.get('userId'), projectId }
  }

  app.get('/:projectId/talk', project, async (c) =>
    c.json(await readTalk(person(c, c.req.valid('param').projectId))),
  )
  app.post('/:projectId/talk', project, message, async (c) => {
    const scope = person(c, c.req.valid('param').projectId)

    if (c.get('teamRole') === 'VIEWER')
      throw new AppError(403, 'forbidden', 'Viewers cannot write in a project')
    await sendToTalk(scope, c.req.valid('json'), deps)

    // No content: the app reads a body from any other answer.
    return c.body(null, 204)
  })

  return app
}
