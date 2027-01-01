// A project's Linear issues. Everyone who sees the project may ask; what comes back is what their
// own Linear account shows. Mounted with the project routes.
import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { requireLinear } from '../linear/availability'
import { currentOwner, personSession } from '../official-mcp/person'
import { canEditProject } from '../projects/access'
import { PROJECT_ID } from '../projects/schema'
import { readProject } from '../projects/service'

import { addReaction, createComment, removeReaction, updateComment } from './comments'
import { listChildren } from './hierarchy'
import {
  childrenQuery,
  commentBody,
  commentEdit,
  createBody,
  detailQuery,
  linkBody,
  listQuery,
  metaQuery,
  optionsQuery,
  patchBody,
  reactionBody,
  splitBody,
  syncBody,
} from './input'
import { readLink, saveLink, saveSync } from './link'
import { readMeta } from './meta'
import { linkOptions } from './options'
import { listIssues, readIssue } from './read'
import { splitIssue } from './split'
import { removeProjectIssueLink } from './store'
import { createTaskRoutes } from './task-routes'
import { createIssue, updateIssue } from './write'

import type { LinearDeps } from '../linear/connections'
import type { TeamAuthVariables } from '../projects/route-env'
import type { ProjectDeps } from '../projects/service'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

const project = zv('param', z.object({ projectId: z.string().regex(PROJECT_ID) }))
const issue = zv('param', z.object({ projectId: z.string().regex(PROJECT_ID), issueId: z.guid() }))

const comment = zv(
  'param',
  z.object({ projectId: z.string().regex(PROJECT_ID), issueId: z.guid(), commentId: z.guid() }),
)
const reaction = zv(
  'param',
  z.object({
    projectId: z.string().regex(PROJECT_ID),
    issueId: z.guid(),
    commentId: z.guid(),
    reactionId: z.guid(),
  }),
)

const enabled = createMiddleware(async (_c, next) => {
  requireLinear()
  await next()
})

export function createIssueRoutes(live: ProjectDeps, deps: LinearDeps = {}) {
  const app = new Hono<Env>()
  const base = '/:projectId/issues'

  /** A project the person does not see is 404 before anything else is looked at. */
  const seen = createMiddleware<Env>(async (c, next) => {
    const who = { teamId: c.get('teamId'), userId: c.get('userId'), role: c.get('teamRole') }

    await readProject(live, who, c.req.param('projectId') ?? '')
    await next()
  })

  app.use(`${base}/*`, enabled, personSession('linear_not_allowed'), seen)

  const open = async (c: Context<Env>, projectId: string) => {
    const role = c.get('teamRole')
    const who = { teamId: c.get('teamId'), userId: c.get('userId'), role }
    const doc = await readProject(live, who, projectId)

    return {
      owner: { ...(await currentOwner(c)), teamRole: role },
      place: { teamId: who.teamId, projectId },
      canEdit: canEditProject(doc, who.userId, role),
    }
  }
  const editor = async (c: Context<Env>, projectId: string) => {
    const opened = await open(c, projectId)

    if (!opened.canEdit)
      throw new AppError(403, 'forbidden', 'Only its maker or an administrator changes a project')

    return opened
  }
  const writer = async (c: Context<Env>, projectId: string) => {
    const opened = await open(c, projectId)

    if (opened.owner.teamRole === 'VIEWER')
      throw new AppError(403, 'forbidden', 'Viewers cannot change issues')

    return opened
  }

  app.route('/', createTaskRoutes(open, writer, deps))
  app.get(`${base}/link`, project, async (c) => {
    const { owner, place, canEdit } = await open(c, c.req.valid('param').projectId)

    return c.json(await readLink(owner, place, canEdit, deps.fetch))
  })
  app.put(`${base}/link`, project, zv('json', linkBody), async (c) => {
    const { owner, place } = await editor(c, c.req.valid('param').projectId)

    await saveLink(owner, place, c.req.valid('json'), deps.fetch)

    return c.json(await readLink(owner, place, true, deps.fetch))
  })
  app.patch(`${base}/link`, project, zv('json', syncBody), async (c) => {
    const { owner, place } = await editor(c, c.req.valid('param').projectId)
    const { sync, expectedRevision } = c.req.valid('json')

    await saveSync(owner.userId, place, sync, expectedRevision)

    return c.json(await readLink(owner, place, true, deps.fetch))
  })
  app.delete(`${base}/link`, project, async (c) => {
    const { place } = await editor(c, c.req.valid('param').projectId)

    await removeProjectIssueLink(place.teamId, place.projectId)

    return c.body(null, 204)
  })
  app.get(`${base}/options`, project, zv('query', optionsQuery), async (c) => {
    const { owner } = await open(c, c.req.valid('param').projectId)

    return c.json(await linkOptions(owner, c.req.valid('query'), deps.fetch))
  })
  app.get(`${base}/meta`, project, zv('query', metaQuery), async (c) => {
    const { owner, place } = await open(c, c.req.valid('param').projectId)

    return c.json(await readMeta(owner, place, c.req.valid('query').after, deps.fetch))
  })
  app.get(base, project, zv('query', listQuery), async (c) => {
    const { owner, place } = await open(c, c.req.valid('param').projectId)

    return c.json(await listIssues(owner, place, c.req.valid('query'), deps.fetch))
  })
  app.post(base, project, zv('json', createBody), async (c) => {
    const { owner, place } = await writer(c, c.req.valid('param').projectId)

    return c.json(await createIssue(owner, place, c.req.valid('json'), deps.fetch), 201)
  })
  app.get(`${base}/:issueId`, issue, zv('query', detailQuery), async (c) => {
    const { projectId, issueId } = c.req.valid('param')
    const { owner, place } = await open(c, projectId)

    return c.json(await readIssue(owner, place, issueId, c.req.valid('query'), deps.fetch))
  })
  app.patch(`${base}/:issueId`, issue, zv('json', patchBody), async (c) => {
    const { projectId, issueId } = c.req.valid('param')
    const { owner, place } = await writer(c, projectId)

    return c.json(await updateIssue(owner, place, issueId, c.req.valid('json'), deps.fetch))
  })
  app.post(`${base}/:issueId/comments`, issue, zv('json', commentBody), async (c) => {
    const { projectId, issueId } = c.req.valid('param')
    const { owner, place } = await writer(c, projectId)

    return c.json(await createComment(owner, place, issueId, c.req.valid('json'), deps.fetch), 201)
  })

  app.post(`${base}/:issueId/split`, issue, zv('json', splitBody), async (c) => {
    const { projectId, issueId } = c.req.valid('param')
    const { owner, place } = await writer(c, projectId)
    const input = c.req.valid('json')

    return c.json(await splitIssue(owner, place, issueId, input, c.req.raw.signal, deps.fetch))
  })

  app.get(`${base}/:issueId/children`, issue, zv('query', childrenQuery), async (c) => {
    const { projectId, issueId } = c.req.valid('param')
    const { owner, place } = await open(c, projectId)

    return c.json(await listChildren(owner, place, issueId, c.req.valid('query'), deps.fetch))
  })
  app.patch(`${base}/:issueId/comments/:commentId`, comment, zv('json', commentEdit), async (c) => {
    const { projectId, ...ids } = c.req.valid('param')
    const { owner, place } = await writer(c, projectId)

    return c.json(await updateComment(owner, place, ids, c.req.valid('json').body, deps.fetch))
  })
  app.post(
    `${base}/:issueId/comments/:commentId/reactions`,
    comment,
    zv('json', reactionBody),
    async (c) => {
      const { projectId, ...ids } = c.req.valid('param')
      const { owner, place } = await writer(c, projectId)

      return c.json(await addReaction(owner, place, ids, c.req.valid('json'), deps.fetch), 201)
    },
  )
  app.delete(`${base}/:issueId/comments/:commentId/reactions/:reactionId`, reaction, async (c) => {
    const { projectId, ...ids } = c.req.valid('param')
    const { owner, place } = await writer(c, projectId)

    await removeReaction(owner, place, ids, deps.fetch)

    return c.body(null, 204)
  })

  return app
}
