// Other Agents in a project's conversation (MEP-2961), under the project routes: only the person who
// made a private project, typing in the signed-in app. No agent, automation or token gets here.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { fromSignedInApp } from '@/mexerica/owner-typed'

import { PROJECT_ID } from '../schema'

import { requireProject } from './access'
import { MAX_PROJECT_AGENTS, addProjectAgent, addableAgents, projectMembers } from './members'
import { sendToCited } from './send'
import { citedStatus } from './status'
import { projectAgents } from './store'
import { retireVisits } from './visit'

import type { Scope } from './members'
import type { TeamAuthVariables } from '../route-env'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

const id = z.string().min(1).max(128)
const project = zv('param', z.object({ projectId: z.string().regex(PROJECT_ID) }))
const member = zv('param', z.object({ projectId: z.string().regex(PROJECT_ID), agentId: id }))
const added = zv('json', z.object({ agentId: id }).strict())
const cited = zv(
  'json',
  z
    .object({
      messageId: id,
      text: z.string().trim().min(1).max(20_000),
      agentIds: z.array(id).min(1).max(MAX_PROJECT_AGENTS),
      alsoBot: z.boolean(),
      locale: z.string().min(2).max(35).optional(),
    })
    .strict(),
)

export function createProjectAgentRoutes(on: () => boolean) {
  const app = new Hono<Env>()
  const person = async (c: Context<Env>, projectId: string): Promise<Scope> => {
    if (!on()) throw new AppError(404, 'not_found', 'Not found')
    if (!fromSignedInApp(c as unknown as Parameters<typeof fromSignedInApp>[0]))
      throw new AppError(403, 'project_people_only', 'Projects are managed by people')

    return { teamId: c.get('teamId'), userId: c.get('userId'), projectId }
  }

  app.get('/:projectId/agents', project, async (c) => {
    const scope = await person(c, c.req.valid('param').projectId)

    await requireProject(scope)
    const [agents, addable] = await Promise.all([projectMembers(scope), addableAgents(scope)])

    return c.json({ agents, addable })
  })
  app.post('/:projectId/agents', project, added, async (c) => {
    const scope = await person(c, c.req.valid('param').projectId)

    await requireProject(scope)
    await addProjectAgent(scope, c.req.valid('json').agentId)

    return c.body(null, 204)
  })
  app.delete('/:projectId/agents/:agentId', member, async (c) => {
    const { projectId, agentId } = c.req.valid('param')
    const scope = await person(c, projectId)

    await requireProject(scope)
    await projectAgents().deleteOne({ _id: `${projectId}:${agentId}`, teamId: scope.teamId })
    await retireVisits(scope.teamId, projectId, agentId)

    return c.body(null, 204)
  })
  app.post('/:projectId/cited', project, cited, async (c) => {
    const scope = await person(c, c.req.valid('param').projectId)

    await sendToCited(scope, c.req.valid('json'))

    // No content: the app reads a body from any other answer.
    return c.body(null, 204)
  })
  app.get('/:projectId/cited', project, async (c) => {
    const scope = await person(c, c.req.valid('param').projectId)

    return c.json({ items: await citedStatus(scope) })
  })

  return app
}
