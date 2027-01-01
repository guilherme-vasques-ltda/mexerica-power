// The routes of the automatic updates. Mounted inside the project issue routes, before the ones
// that take an issue id.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { LINEAR_TASK_REQUEST_MAX } from '../linear/task-contract'
import { PROJECT_ID } from '../projects/schema'

import { findIssueLink } from './store'
import { saveConsent, saveCreateConsent } from './sync-store'
import { wakeIssueSync } from './sync-sweeper'
import { makeDue } from './sync-wake'
import { chooseIssue, retryTask } from './task-change'
import { listTasks } from './task-list'
import { startBots, startFromIssue } from './task-start'

import type { LinkPlace } from './link'
import type { LinearDeps, Owner } from '../linear/connections'
import type { TeamAuthVariables } from '../projects/route-env'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }
type Open = (c: Context<Env>, projectId: string) => Promise<{ owner: Owner; place: LinkPlace }>

const projectId = z.string().regex(PROJECT_ID)
const project = zv('param', z.object({ projectId }))
const task = zv('param', z.object({ projectId, sessionId: z.string().min(1).max(128) }))
const issue = zv('param', z.object({ projectId, issueId: z.guid() }))
const tasksQuery = zv(
  'query',
  z.object({ issueId: z.guid().optional(), sessionId: z.string().min(1).max(128).optional() }),
)
const consentBody = zv(
  'json',
  z
    .object({
      allowed: z.boolean(),
      generation: z.guid(),
      /** Answers only about creating issues, beside a yes that already counts. */
      create: z.boolean().optional(),
      /** The question the person answered said that a yes covers creating issues too. */
      creating: z.literal(true).optional(),
    })
    .strict()
    .refine((body) => body.allowed || (body.create === undefined && !body.creating))
    .refine((body) => body.create === undefined || !body.creating),
)
const chooseBody = zv('json', z.object({ issueId: z.guid().nullable() }).strict())
const startBody = zv(
  'json',
  z
    .object({
      id: z.guid(),
      botId: z.string().min(1).max(128),
      request: z.string().trim().min(1).max(LINEAR_TASK_REQUEST_MAX),
      locale: z
        .string()
        .regex(/^[a-zA-Z0-9-]{1,35}$/u)
        .optional(),
      another: z.boolean().optional(),
    })
    .strict(),
)

export function createTaskRoutes(open: Open, writer: Open, deps: LinearDeps) {
  const app = new Hono<Env>()
  const base = '/:projectId/issues'

  app.put(`${base}/consent`, project, consentBody, async (c) => {
    const { owner, place } = await open(c, c.req.valid('param').projectId)
    const { allowed, generation, create, creating } = c.req.valid('json')

    // A yes said now would count later, once the role lets them write. A no is always taken.
    if (owner.teamRole === 'VIEWER' && allowed && create !== false)
      throw new AppError(403, 'forbidden', 'Viewers cannot change issues')
    const link = await findIssueLink(place.teamId, place.projectId)

    if (!link) throw new AppError(404, 'not_found', 'This project is not linked to Linear')
    const changed = () =>
      new AppError(409, 'project_changed', 'The project changed elsewhere; refresh and retry')
    const person = { ...place, userId: owner.userId }

    if (link.generation !== generation) throw changed()
    if (create === undefined) {
      const told = Boolean(creating) && link.sync.enabled && link.sync.createIssue

      await saveConsent(person, generation, allowed, told)
    } else if (!(await saveCreateConsent(person, generation, create))) throw changed()
    await makeDue({ teamId: place.teamId, projectId: place.projectId, ownerUserId: owner.userId })
    wakeIssueSync()

    return c.json({ consent: allowed ? 'yes' : 'no' })
  })
  app.get(`${base}/tasks`, project, tasksQuery, async (c) => {
    const { owner, place } = await open(c, c.req.valid('param').projectId)

    return c.json(await listTasks(owner, place, c.req.valid('query'), deps.fetch))
  })
  app.get(`${base}/bots`, project, async (c) => {
    const { owner, place } = await writer(c, c.req.valid('param').projectId)

    return c.json(await startBots(owner, place))
  })
  app.put(`${base}/tasks/:sessionId`, task, chooseBody, async (c) => {
    const { projectId: id, sessionId } = c.req.valid('param')
    const { owner, place } = await writer(c, id)
    const { issueId } = c.req.valid('json')

    return c.json(await chooseIssue(owner, place, sessionId, issueId, deps.fetch))
  })
  app.post(`${base}/tasks/:sessionId/retry`, task, async (c) => {
    const { projectId: id, sessionId } = c.req.valid('param')
    const { owner, place } = await writer(c, id)

    return c.json(await retryTask(owner, place, sessionId, deps.fetch))
  })
  app.post(`${base}/:issueId/start`, issue, startBody, async (c) => {
    const { projectId: id, issueId } = c.req.valid('param')
    const { owner, place } = await writer(c, id)
    const started = await startFromIssue(owner, place, issueId, c.req.valid('json'), deps.fetch)

    return c.json(started, started.existing ? 200 : 201)
  })

  return app
}
