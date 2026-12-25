import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import { config } from '@/config'
import { desktopCallbackResponse } from '@/lib/desktop-callback-page'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { appLink } from '../app-link'
import { currentEntry } from '../official-mcp/membership'

import { AGENT_CALLBACK, agentAuthorizationAvailable } from './agent-config'
import {
  completeAgentConsent,
  disconnectAgent,
  finishAgentCallback,
  startAgentConsent,
} from './agent-consent'
import { googleCalendarAvailable, requireGoogleCalendar } from './availability'
import { connectionId, disconnectAccount, listAccounts, updateAccount } from './connections'
import { startGoogleCalendarSweep } from './departures'
import { createEventFor, deleteEventFor, updateEventFor } from './event-changes'
import { calendarsFor, eventsFor } from './events'
import { completeSignIn, finishCallback, startSignIn } from './flow'
import {
  addFeed,
  deleteFeed,
  feedsAvailable,
  listFeeds,
  renameFeed,
  requireFeeds,
} from './feeds/feeds'
import { eventInput } from './input'

import type { ConnectionDeps } from './connections'
import type { Owner } from './events-model'
import type { FeedFetchDeps } from './feeds/fetch'
import type { AuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

const DESKTOP_RETURN = appLink('google-calendar-callback')
const AGENT_DESKTOP_RETURN = appLink('google-calendar-agent-callback')
const initiator = z.string().min(32).max(128)
const PERSON = { kind: 'person' } as const

const startBody = z.object({ initiator }).strict()
const completeBody = z
  .object({ state: z.string().min(1).max(256), code: z.string().min(1).max(256), initiator })
  .strict()
const accountBody = z
  .object({
    label: z.string().trim().max(40).nullable().optional(),
    hiddenCalendarIds: z.array(z.string().min(1).max(512)).max(200).optional(),
  })
  .strict()
const windowQuery = z.object({ from: z.string().max(64), to: z.string().max(64) })
const eventBody = eventInput.strict()
/**
 * The id the app gives a new event, so a repeated save finds the first one: a UUID without dashes
 * (Google takes a-v and 0-9). In the query, as an older server refuses an unknown field in the body.
 */
const newEventId = z.string().regex(/^[0-9a-f]{32}$/u)
const feedName = z.object({ name: z.string().trim().min(1).max(60) }).strict()
const feedBody = z
  .object({ name: z.string().trim().min(1).max(60), url: z.string().min(1).max(2048) })
  .strict()

type Vars = { Variables: AuthVariables & { teamId: string } }

/**
 * The person's own calendars are managed and read here only by the person, signed in to the app:
 * a CLI token, an agent run or a conversation's runtime token is refused, since a Bot may hold
 * any of them. Bots reach the calendar only through their tools, under the direct-chat rule.
 */
export const personSessionOnly = createMiddleware<Vars>(async (c, next) => {
  if (
    !c.get('sessionId') ||
    c.get('cliToken') ||
    c.get('agentRun') ||
    c.get('previewConversationOwnerUserId') ||
    c.get('previewCredentialLimit')
  ) {
    throw new AppError(
      403,
      'google_calendar_person_only',
      'Only the person, in the app, can do this',
    )
  }
  await next()
})

/** A person's own Google Calendar in a team: connect, choose calendars, and act on events. */
export function createGoogleCalendarRoutes(
  deps: ConnectionDeps = {},
  feedDeps: FeedFetchDeps = {},
) {
  const team = new Hono<Vars>()

  team.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })
  team.use('*', personSessionOnly)

  const owner = async (c: { get: (key: 'teamId' | 'userId') => string }): Promise<Owner> => {
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    const membership = await currentEntry(teamId, userId)

    if (membership === null) throw new AppError(403, 'forbidden', 'Only a member of this team')

    return { teamId, userId, membership }
  }
  const agentOwner = async (c: Context<Vars>) => ({
    ...(await owner(c)),
    id: connectionId(c.req.param('id') ?? ''),
    sessionId: c.get('sessionId') ?? '',
  })

  team.get('/', async (c) => {
    const available = googleCalendarAvailable()
    const me = await owner(c)

    return c.json({
      version: 1 as const,
      google: { available, agentAuthorizationAvailable: agentAuthorizationAvailable() },
      feeds: { available: feedsAvailable() },
      accounts: available ? await listAccounts(me) : [],
      ...(feedsAvailable() ? { feedList: await listFeeds(me) } : {}),
    })
  })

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

  team.post('/accounts/:id/agent/start', zv('json', startBody), async (c) =>
    c.json(await startAgentConsent({ ...(await agentOwner(c)), ...c.req.valid('json') }, deps)),
  )

  team.post('/accounts/:id/agent/complete', zv('json', completeBody), async (c) =>
    c.json(await completeAgentConsent({ ...(await agentOwner(c)), ...c.req.valid('json') }, deps)),
  )

  team.delete('/accounts/:id/agent', async (c) =>
    c.json(await disconnectAgent(await agentOwner(c), deps)),
  )

  team.use('/accounts/*', async (_c, next) => {
    requireGoogleCalendar()
    await next()
  })
  team.use('/events', async (_c, next) => {
    if (!googleCalendarAvailable()) requireFeeds()
    await next()
  })
  team.use('/feeds/*', async (_c, next) => {
    requireFeeds()
    await next()
  })
  team.use('/feeds', async (_c, next) => {
    requireFeeds()
    await next()
  })

  team.post('/feeds', zv('json', feedBody), async (c) =>
    c.json(await addFeed(await owner(c), c.req.valid('json'), feedDeps)),
  )

  team.patch('/feeds/:id', zv('json', feedName), async (c) =>
    c.json(await renameFeed(await owner(c), c.req.param('id'), c.req.valid('json').name)),
  )

  team.delete('/feeds/:id', async (c) =>
    c.json(await deleteFeed(await owner(c), c.req.param('id'))),
  )

  team.get('/accounts/:id/calendars', async (c) =>
    c.json({ calendars: await calendarsFor(await owner(c), c.req.param('id'), deps) }),
  )

  team.patch('/accounts/:id', zv('json', accountBody), async (c) => {
    const me = await owner(c)

    return c.json(await updateAccount({ ...me, id: c.req.param('id') }, c.req.valid('json')))
  })

  team.delete('/accounts/:id', async (c) => {
    const me = await owner(c)

    return c.json(await disconnectAccount({ ...me, id: c.req.param('id') }, deps))
  })

  team.get('/events', zv('query', windowQuery), async (c) =>
    c.json(await eventsFor(await owner(c), c.req.valid('query'), PERSON, deps)),
  )

  team.post(
    '/accounts/:id/calendars/:calendarId/events',
    zv('query', z.object({ newId: newEventId.optional() })),
    zv('json', eventBody),
    async (c) =>
      c.json(
        await createEventFor(
          await owner(c),
          { accountId: c.req.param('id'), calendarId: c.req.param('calendarId') },
          c.req.valid('json'),
          PERSON,
          deps,
          c.req.valid('query').newId,
        ),
      ),
  )

  team.patch(
    '/accounts/:id/calendars/:calendarId/events/:eventId',
    zv('json', eventBody),
    async (c) =>
      c.json(
        await updateEventFor(
          await owner(c),
          {
            accountId: c.req.param('id'),
            calendarId: c.req.param('calendarId'),
            eventId: c.req.param('eventId'),
          },
          c.req.valid('json'),
          PERSON,
          deps,
        ),
      ),
  )

  team.delete('/accounts/:id/calendars/:calendarId/events/:eventId', async (c) =>
    c.json(
      await deleteEventFor(
        await owner(c),
        {
          accountId: c.req.param('id'),
          calendarId: c.req.param('calendarId'),
          eventId: c.req.param('eventId'),
        },
        PERSON,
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

  callback.get(AGENT_CALLBACK, async (c) => {
    c.header('Cache-Control', 'no-store')
    c.header('Referrer-Policy', 'no-referrer')
    const result = await finishAgentCallback(
      { code: c.req.query('code'), state: c.req.query('state'), error: c.req.query('error') },
      deps,
    ).catch(() => ({ error: 'callback_failed' }))

    return desktopCallbackResponse(c, AGENT_DESKTOP_RETURN, result)
  })

  return { team, callback }
}

export const googleCalendarRoutes = createGoogleCalendarRoutes()

if (
  config.mexericaGoogleCalendar.enabled ||
  config.mexericaGoogleCalendar.feedsEnabled ||
  config.mexericaGoogleCalendar.agentEnabled
) {
  startGoogleCalendarSweep()
}
