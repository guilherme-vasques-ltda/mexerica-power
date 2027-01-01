import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { personalNotesEnabled } from '../personal-notes/availability'
import { ownsPersonalNote } from '../personal-notes/store'

import { personalTasksEnabled } from './availability'
import { id } from './command'
import { notFound } from './errors'
import { operation } from './model'
import { weekView } from './week-view'
import { createPersonalTasksService, mongoPersonalTasks } from './store'

import type { Snapshot } from './model'
import type { Owner } from './store'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

type Env = { Variables: TeamAuthVariables & { personalTasksOwner: Owner } }
type Deps = {
  enabled: (owner: Owner) => boolean
  /** Time set aside in the Agenda; off, it is neither offered nor read nor written. */
  blocks?: () => boolean
  completionNotices?: () => boolean
  notesEnabled?: (owner: Owner) => boolean
  ownsNote?: (owner: Owner, id: string) => Promise<boolean>
  server: string
  service: ReturnType<typeof createPersonalTasksService>
}

export function createPersonalTasksRoutes(
  deps: Deps = {
    enabled: personalTasksEnabled,
    blocks: () => config.mexericaPersonalTasks.blocks,
    completionNotices: () => config.mexericaPersonalTasks.completionNotices,
    notesEnabled: personalNotesEnabled,
    ownsNote: ownsPersonalNote,
    server: config.auth.publicBaseUrl,
    service: createPersonalTasksService(mongoPersonalTasks, config.auth.jwtSecret ?? ''),
  },
) {
  const app = new Hono<Env>()
  const blocksOn = () => deps.blocks?.() ?? true
  const completionNoticesOn = () => deps.completionNotices?.() ?? false
  const meetingTasksOn = (owner: Owner) => Boolean(deps.ownsNote && deps.notesEnabled?.(owner))
  const canLinkNote = (owner: Owner, id: string) =>
    meetingTasksOn(owner) && deps.ownsNote?.(owner, id)
  const offered = ({ blocks, lists, completionNotices, ...snapshot }: Snapshot) => ({
    ...snapshot,
    lists: lists.map(({ createdRev: _private, ...list }) => list),
    ...(blocks && blocksOn() ? { blocks } : {}),
    ...(completionNotices && completionNoticesOn() ? { completionNotices } : {}),
  })

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    const userId = c.get('userId')

    if (
      !userId ||
      !c.get('sessionId') ||
      c.get('agentRun') ||
      c.get('cliToken') ||
      c.get('previewConversationOwnerUserId') ||
      c.get('previewCredentialLimit') ||
      c.req.header('X-Mexerica-Expected-User') !== userId
    )
      return notFound()
    const owner = { teamId: c.get('team').id, userId, server: deps.server }

    if (!deps.enabled(owner)) return notFound()
    if (new URL(c.req.url).search && !c.req.path.endsWith('/week'))
      throw new AppError(400, 'invalid_request', 'Unexpected personal tasks query parameters.')
    c.set('personalTasksOwner', owner)
    await next()
  })

  app.get('/capability', (c) =>
    c.json({
      personalTasks: true,
      version: 1,
      features: [
        'details',
        'repeat',
        'archive',
        'weekPlan',
        ...(blocksOn() ? ['blocks'] : []),
        ...(completionNoticesOn() ? ['completionNotices'] : []),
        ...(meetingTasksOn(c.get('personalTasksOwner')) ? ['meetingTasks'] : []),
      ],
      teamName: c.get('team').name,
    }),
  )
  app.get('/snapshot', async (c) =>
    c.json(offered(await deps.service.snapshot(c.get('personalTasksOwner')))),
  )
  app.get('/week', async (c) =>
    c.json(await deps.service.week(c.get('personalTasksOwner'), weekView(c.req.query()))),
  )
  app.get('/meeting-links/:id', async (c) => {
    const noteId = id.safeParse(c.req.param('id'))
    const owner = c.get('personalTasksOwner')

    if (!noteId.success || !(await canLinkNote(owner, noteId.data))) return notFound()

    return c.json(await deps.service.meetingLinks(owner, noteId.data))
  })
  app.post('/apply', bodyLimit({ maxSize: 16_384 }), async (c) => {
    const body: unknown = await c.req.json().catch(() => null)
    const parsed = operation.safeParse(body)

    if (!parsed.success)
      throw new AppError(400, 'invalid_request', 'Invalid personal tasks operation.')
    if (parsed.data.kind === 'item.completion_notice' && !completionNoticesOn())
      throw new AppError(
        409,
        'personal_tasks_notices_off',
        'Completion notices are turned off here.',
      )
    if (parsed.data.kind.startsWith('block.') && !blocksOn())
      throw new AppError(
        409,
        'personal_tasks_blocks_off',
        'Setting time aside is turned off on this server.',
      )

    const owner = c.get('personalTasksOwner')
    const step = parsed.data.kind === 'item.create' && parsed.data.meetingStep

    if (step && !(await canLinkNote(owner, step.noteId))) return notFound()
    const { revision, snapshot } = await deps.service.apply(owner, parsed.data)

    // The whole list only for who shows it: the others read just whether it worked.
    return c.json(
      c.req.header('Prefer') === 'return=representation'
        ? { revision, snapshot: offered(snapshot) }
        : { revision },
    )
  })

  return app
}
