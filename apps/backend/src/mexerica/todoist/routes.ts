import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { desktopCallbackResponse } from '@/lib/desktop-callback-page'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { newBotsChoice } from '../account-bots'
import { appLink } from '../app-link'
import { personOnly } from '../calendly/routes'
import { botAccessChoice } from '../connection-bot-access'
import { CONNECTION_EFFECTS } from '../connection-policy'
import { currentEntry } from '../official-mcp/membership'
import { INBOX } from '../personal-tasks/model'

import { requireTodoist, todoistAvailable } from './availability'
import {
  accountView,
  connectionOf,
  disconnect,
  MAX_PROJECTS,
  projectsOf,
  setBot,
  setNewBots,
  setProjects,
} from './connections'
import { startTodoistSweep } from './departures'
import { saveDraftAccess } from './draft-access'
import { completeSignIn, finishCallback, startSignIn } from './flow'
import { TODOIST_PURPOSES } from './store'
import { resolveConflict, setPaused, startSync, stopSync, syncNow, syncOf } from './sync/links'
import { listsOf, tasksOn } from './sync/local'
import { previewSync } from './sync/preview'
import { runOne } from './sync/round'
import { SYNC_FIELDS } from './sync/types'

import type { Owner } from './connections'
import type { TodoistPurpose } from './store'
import type { TodoistDeps } from './tokens'
import type { AuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

const DESKTOP_RETURN = appLink('todoist-callback')

const initiator = z.string().min(32).max(128)
const purpose = z.enum(TODOIST_PURPOSES)
const oneTime = z.string().min(1).max(256)
const startBody = z
  .object({ purpose, initiator, bots: botAccessChoice.optional() })
  .strict()
  .refine((body) => !(body.bots && body.purpose === 'sync'))
const completeBody = z.object({ state: oneTime, code: oneTime, initiator }).strict()
const todoistId = z.string().min(1).max(64)
const projectsBody = z
  .object({ allProjects: z.boolean(), projectIds: z.array(todoistId).max(MAX_PROJECTS) })
  .strict()
const botBody = z.object({ effects: z.array(z.enum(CONNECTION_EFFECTS)).max(4) }).strict()
const draftAccessBody = botBody.extend({
  channelId: z.string().min(1).max(128),
  botId: z.string().min(1).max(128),
  projectId: todoistId,
  revision: z.string().length(64),
})
const choice = { projectId: todoistId, listId: z.union([z.literal(INBOX), z.guid()]) }
const previewBody = z.object(choice).strict()
const syncBody = z.object({ ...choice, token: z.string().min(1).max(128) }).strict()
const pausedBody = z.object({ paused: z.boolean() }).strict()
const resolveBody = z
  .object({
    pairId: z.guid(),
    field: z.enum(SYNC_FIELDS),
    token: z.string().min(1).max(128),
    keep: z.enum(['mexerica', 'todoist']),
  })
  .strict()

type Vars = { Variables: AuthVariables & { teamId: string } }

const purposeOf = (raw: string | undefined): TodoistPurpose => {
  const parsed = purpose.safeParse(raw)

  if (!parsed.success) throw new AppError(404, 'not_found', 'Not found')

  return parsed.data
}

/**
 * A person's own Todoist in a team, managed only by the person signed in to the app: a Bot never
 * allows itself, chooses projects or turns the sync on.
 */
export function createTodoistRoutes(deps: TodoistDeps = {}) {
  const team = new Hono<Vars>()

  team.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })
  team.use('*', personOnly)
  team.use('/*', async (c, next) => {
    // The list answers even when off, so the app can say so; everything else needs it on.
    if (!(c.req.method === 'GET' && c.req.path.endsWith('/todoist'))) requireTodoist()
    await next()
  })

  const owner = async (c: Context<Vars>): Promise<Owner> => {
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    const membership = await currentEntry(teamId, userId)

    if (membership === null) throw new AppError(403, 'forbidden', 'Only a member of this team')

    return { teamId, userId, membership }
  }

  team.get('/', async (c) => {
    if (!todoistAvailable()) {
      return c.json({
        version: 1 as const,
        available: false,
        bots: null,
        sync: { available: false, account: null, lists: [], link: null },
      })
    }
    const who = await owner(c)
    const bots = await connectionOf(who, 'bots')
    const sync = await connectionOf(who, 'sync')

    return c.json({
      version: 1 as const,
      /** A new account asks which Bots use it. */
      botAccess: true as const,
      openTasks: true as const,
      ...(config.mexericaTodoist.draftAccess && { draftAccess: true as const }),
      available: true,
      bots: bots && accountView(bots),
      sync: {
        available: tasksOn(who),
        account: sync && accountView(sync),
        /** Their own lists to choose from, besides the inbox; read only once they signed in for it. */
        lists: sync ? await listsOf(who) : [],
        link: await syncOf(who),
      },
    })
  })

  team.post('/start', zv('json', startBody), async (c) => {
    const { bots, ...body } = c.req.valid('json')
    const person = { teamId: c.get('teamId'), userId: c.get('userId') }

    return c.json(
      await startSignIn({ ...person, ...body, ...(bots ? { botAccess: bots } : {}) }, deps),
    )
  })

  team.post('/complete', zv('json', completeBody), async (c) =>
    c.json(
      await completeSignIn(
        { teamId: c.get('teamId'), userId: c.get('userId'), ...c.req.valid('json') },
        deps,
      ),
    ),
  )

  team.get('/connections/:purpose/projects', async (c) =>
    c.json({
      projects: await projectsOf(await owner(c), purposeOf(c.req.param('purpose')), deps),
    }),
  )

  team.delete('/connections/:purpose', async (c) =>
    c.json(await disconnect(await owner(c), purposeOf(c.req.param('purpose')), deps)),
  )

  team.put('/projects', zv('json', projectsBody), async (c) =>
    c.json(await setProjects(await owner(c), c.req.valid('json'))),
  )

  team.put('/new-bots', zv('json', newBotsChoice), async (c) =>
    c.json(await setNewBots(await owner(c), c.req.valid('json').allowed)),
  )

  team.put('/draft-access', zv('json', draftAccessBody), async (c) => {
    if (!config.mexericaTodoist.draftAccess) throw new AppError(404, 'not_found', 'Not found')

    return c.json(await saveDraftAccess(await owner(c), c.req.valid('json'), deps))
  })

  team.put('/bots/:botId', zv('json', botBody), async (c) =>
    c.json(await setBot(await owner(c), c.req.param('botId'), c.req.valid('json').effects)),
  )

  team.post('/sync/preview', zv('json', previewBody), async (c) =>
    c.json(await previewSync(await owner(c), c.req.valid('json'), deps)),
  )

  team.post('/sync', zv('json', syncBody), async (c) => {
    const who = await owner(c)
    const view = await startSync(who, c.req.valid('json'), deps)

    // The first copy may be long, so it runs on its own; the app reads its progress.
    void runOne({ teamId: who.teamId, userId: who.userId }, deps).catch(() => {})

    return c.json(view)
  })

  team.patch('/sync', zv('json', pausedBody), async (c) =>
    c.json(await setPaused(await owner(c), c.req.valid('json').paused)),
  )

  team.post('/sync/run', async (c) => c.json(await syncNow(await owner(c), deps)))

  team.post('/sync/resolve', zv('json', resolveBody), async (c) =>
    c.json(await resolveConflict(await owner(c), c.req.valid('json'))),
  )

  team.delete('/sync', async (c) => {
    await stopSync(await owner(c))

    return c.json({ ok: true })
  })

  const callback = new Hono()

  callback.get('/oauth/callback', async (c) => {
    c.header('Cache-Control', 'no-store')
    c.header('Referrer-Policy', 'no-referrer')
    const result = await finishCallback(
      { code: c.req.query('code'), state: c.req.query('state'), error: c.req.query('error') },
      deps,
    ).catch(() => ({ error: 'callback_failed' }))

    return desktopCallbackResponse(c, DESKTOP_RETURN, result)
  })

  return { team, callback }
}

export const todoistRoutes = createTodoistRoutes()

if (todoistAvailable()) startTodoistSweep()
