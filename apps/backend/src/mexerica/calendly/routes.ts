import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { CONNECTION_EFFECTS } from '../connection-policy'
import { currentEntry } from '../official-mcp/membership'

import { calendlyAvailable, requireCalendly } from './availability'
import { connectAccount } from './connect'
import {
  accountId,
  accountView,
  CALENDLY_SCOPES,
  disconnectAccount,
  listAccounts,
  notFound,
  renameAccount,
  setAccountBot,
  setNoticeSwitches,
} from './connections'
import { startCalendlySweep } from './departures'
import { dropHook, refreshHook } from './hooks'
import { eventsFor, meetingFor } from './service'

import type { CalendlyDeps, Owner } from './connections'
import type { AuthVariables } from '@/lib/identity/request-variables'

const PERSON = { kind: 'person' } as const

const keyBody = z.object({ key: z.string().min(1).max(4096) }).strict()
const nameBody = z.object({ name: z.string().trim().max(64).nullable() }).strict()
const botBody = z.object({ effects: z.array(z.enum(CONNECTION_EFFECTS)).max(4) }).strict()
const noticesBody = z
  .object({ booked: z.boolean(), canceled: z.boolean(), rescheduled: z.boolean() })
  .strict()
const windowQuery = z.object({ from: z.string().max(64), to: z.string().max(64) })

type Vars = { Variables: AuthVariables & { teamId: string } }

/**
 * The person's Calendly accounts are managed here only by the person, signed in to the app: a CLI
 * token, an agent run or a conversation's token is refused, so a Bot never allows itself.
 */
export const personOnly = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
  if (
    !c.get('sessionId') ||
    c.get('cliToken') ||
    c.get('agentRun') ||
    c.get('previewConversationOwnerUserId') ||
    c.get('previewCredentialLimit')
  ) {
    throw new AppError(403, 'calendly_person_only', 'Only the person, in the app, can do this')
  }
  await next()
})

/** A person's own Calendly accounts in a team: connect with a key, name, allow Bots, read. */
export function createCalendlyRoutes(deps: CalendlyDeps = {}) {
  const team = new Hono<Vars>()

  team.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })
  team.use('*', personOnly)

  const owner = async (c: { get: (key: 'teamId' | 'userId') => string }): Promise<Owner> => {
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    const membership = await currentEntry(teamId, userId)

    if (membership === null) throw new AppError(403, 'forbidden', 'Only a member of this team')

    return { teamId, userId, membership }
  }

  team.get('/', async (c) => {
    const available = calendlyAvailable()

    return c.json({
      version: 1 as const,
      available,
      scopes: CALENDLY_SCOPES,
      accounts: available ? await listAccounts(await owner(c), deps) : [],
    })
  })

  team.use('/accounts/*', async (_c, next) => {
    requireCalendly()
    await next()
  })
  team.use('/accounts', async (_c, next) => {
    requireCalendly()
    await next()
  })
  team.use('/events', async (_c, next) => {
    requireCalendly()
    await next()
  })

  /** The account as stored after its booking notices are brought in line. */
  const withNotices = async (who: Owner, id: string) => {
    const row = await refreshHook(who, accountId(id), deps)

    if (!row) throw notFound()

    return accountView(row, deps)
  }

  team.post('/accounts', zv('json', keyBody), async (c) => {
    const who = await owner(c)
    const connected = await connectAccount(who, c.req.valid('json').key, deps)

    return c.json(await withNotices(who, connected.id))
  })

  team.put('/accounts/:id/notices', zv('json', noticesBody), async (c) => {
    const who = await owner(c)
    const row = await setNoticeSwitches(who, c.req.param('id'), c.req.valid('json'))

    return c.json(await withNotices(who, row._id.toHexString()))
  })

  team.patch('/accounts/:id', zv('json', nameBody), async (c) =>
    c.json(await renameAccount(await owner(c), c.req.param('id'), c.req.valid('json').name)),
  )

  team.put('/accounts/:id/bots/:botId', zv('json', botBody), async (c) =>
    c.json(
      await setAccountBot(
        await owner(c),
        c.req.param('id'),
        c.req.param('botId'),
        c.req.valid('json').effects,
      ),
    ),
  )

  team.delete('/accounts/:id', async (c) => {
    await dropHook(await disconnectAccount(await owner(c), c.req.param('id')), deps)

    return c.json({ ok: true })
  })

  team.get('/events', zv('query', windowQuery), async (c) =>
    c.json(await eventsFor(await owner(c), c.req.valid('query'), PERSON, deps)),
  )

  team.get('/accounts/:id/events/:eventId', async (c) =>
    c.json(
      await meetingFor(
        await owner(c),
        { accountId: c.req.param('id'), eventId: c.req.param('eventId') },
        PERSON,
        deps,
      ),
    ),
  )

  return { team }
}

export const calendlyRoutes = createCalendlyRoutes()

if (calendlyAvailable()) startCalendlySweep()
