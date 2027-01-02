import { Hono } from 'hono'
import { z } from 'zod'

import { desktopCallbackResponse } from '@/lib/desktop-callback-page'
import { zv } from '@/lib/validate'

import { appLink } from '../app-link'
import { startDepartureSweep } from '../official-mcp/departure-sweep'
import { currentOwner, personSession } from '../official-mcp/person'

import { disconnect } from './accounts'
import { inboxAvailable, inboxConfigured, inboxUnavailable } from './availability'
import { reconcileInboxDepartures } from './departures'
import { checkReply, sendReply } from './replies'
import { resolveReply } from './reply-resolve'
import { completeSignIn, finishCallback, startSignIn } from './flow'
import { acknowledgeGap, followLink, setFollow } from './follow'
import { contextOf, inboxOf } from './list'
import { MARK_ACTIONS, setMark } from './marks'
import { createSlackInboxEvents } from './slack/routes'
import './sources'
import { INBOX_SOURCES } from './types'

import type { InboxDeps } from './types'
import type { AuthVariables } from '@/lib/identity/request-variables'

const DESKTOP_RETURN = appLink('personal-inbox-callback')

const initiator = z.string().min(32).max(128)
const oneTime = z.string().min(1).max(256)
const startBody = z
  .object({
    source: z.enum(INBOX_SOURCES),
    initiator,
    accountId: z.string().min(1).max(64).optional(),
    write: z.boolean().optional(),
  })
  .strict()
const completeBody = z.object({ state: oneTime, code: oneTime, initiator }).strict()
const itemKey = z.string().min(1).max(512)
const gapBody = z.object({ until: z.iso.datetime() }).strict()
const replyBody = z
  .object({
    operationId: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/u),
    key: itemKey,
    text: z.string().trim().min(1).max(4000),
    shared: z.boolean().optional(),
  })
  .strict()
const resolveBody = z.object({ sent: z.boolean() }).strict()
const linkBody = z.object({ link: z.string().min(1).max(2048) }).strict()
const followBody = z.object({ key: itemKey, following: z.boolean() }).strict()
const markBody = z
  .object({
    accountId: z.string().min(1).max(64),
    key: itemKey,
    version: z.number().int().nonnegative(),
    action: z.enum(MARK_ACTIONS),
    until: z.iso.datetime().optional(),
  })
  .strict()

type Vars = { Variables: AuthVariables & { teamId: string } }

/**
 * A person's own Slack and Asana in a team, for the person signed in to the app and nobody else:
 * no Agent reads or changes any of it.
 */
export function createPersonalInboxRoutes(deps: Parameters<typeof createSlackInboxEvents>[0] = {}) {
  const team = new Hono<Vars>()

  team.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })
  team.use('*', personSession('personal_inbox_person_only'))
  team.use('/*', async (c, next) => {
    // The list answers even when off, so the app hides it; everything else needs the team to have it.
    const list = c.req.method === 'GET' && c.req.path.endsWith('/personal-inbox')

    if (!list && !inboxAvailable(c.get('teamId'))) throw inboxUnavailable()
    await next()
  })

  team.get('/', async (c) =>
    c.json(await inboxOf(inboxAvailable(c.get('teamId')) ? await currentOwner(c) : null, deps)),
  )

  team.post('/start', zv('json', startBody), async (c) =>
    c.json(
      await startSignIn(
        { teamId: c.get('teamId'), userId: c.get('userId'), ...c.req.valid('json') },
        deps,
      ),
    ),
  )

  team.post('/complete', zv('json', completeBody), async (c) =>
    c.json(
      await completeSignIn(
        { teamId: c.get('teamId'), userId: c.get('userId'), ...c.req.valid('json') },
        deps,
      ),
    ),
  )

  team.delete('/accounts/:accountId', async (c) =>
    c.json(await disconnect(await currentOwner(c), c.req.param('accountId'), deps)),
  )

  team.put('/marks', zv('json', markBody), async (c) => {
    await setMark(await currentOwner(c), c.req.valid('json'), deps.now?.())

    return c.json({ ok: true })
  })

  team.put('/accounts/:accountId/follow', zv('json', followBody), async (c) => {
    const input = { accountId: c.req.param('accountId')!, ...c.req.valid('json') }

    await setFollow(await currentOwner(c), input, deps)

    return c.json({ ok: true })
  })

  team.post('/accounts/:accountId/follow-link', zv('json', linkBody), async (c) => {
    const input = { accountId: c.req.param('accountId')!, ...c.req.valid('json') }

    await followLink(await currentOwner(c), input, deps)

    return c.json({ ok: true })
  })

  team.put('/accounts/:accountId/gap', zv('json', gapBody), async (c) => {
    const { until } = c.req.valid('json')

    await acknowledgeGap(await currentOwner(c), c.req.param('accountId')!, until)

    return c.json({ ok: true })
  })

  team.post('/accounts/:accountId/replies', zv('json', replyBody), async (c) => {
    const input = { accountId: c.req.param('accountId')!, ...c.req.valid('json') }

    return c.json(await sendReply(await currentOwner(c), input, deps))
  })

  team.post('/replies/:operationId/check', async (c) =>
    c.json(await checkReply(await currentOwner(c), c.req.param('operationId')!, deps)),
  )

  team.post('/replies/:operationId/resolve', zv('json', resolveBody), async (c) => {
    const { sent } = c.req.valid('json')
    const operationId = c.req.param('operationId')!

    return c.json(await resolveReply(await currentOwner(c), operationId, sent, deps))
  })

  team.get('/accounts/:accountId/context', zv('query', z.object({ key: itemKey })), async (c) =>
    c.json(
      await contextOf(
        await currentOwner(c),
        c.req.param('accountId')!,
        c.req.valid('query').key,
        deps,
      ),
    ),
  )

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

  callback.route('/slack', createSlackInboxEvents(deps))

  return { team, callback }
}

export const personalInboxRoutes = createPersonalInboxRoutes()

if (inboxConfigured()) startDepartureSweep(reconcileInboxDepartures)
