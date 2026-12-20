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
  CALENDLY_SCOPES,
  disconnectAccount,
  listAccounts,
  renameAccount,
  setAccountBot,
} from './connections'
import { startCalendlySweep } from './departures'
import { eventsFor, meetingFor } from './service'

import type { CalendlyDeps, Owner } from './connections'
import type { AuthVariables } from '@/lib/identity/request-variables'

const PERSON = { kind: 'person' } as const

const keyBody = z.object({ key: z.string().min(1).max(4096) }).strict()
const nameBody = z.object({ name: z.string().trim().max(64).nullable() }).strict()
const botBody = z.object({ effects: z.array(z.enum(CONNECTION_EFFECTS)).max(4) }).strict()
const windowQuery = z.object({ from: z.string().max(64), to: z.string().max(64) })

type Vars = { Variables: AuthVariables & { teamId: string } }

/**
 * The person's Calendly accounts are managed here only by the person, signed in to the app: a CLI
 * token, an agent run or a conversation's token is refused, so a Bot never allows itself.
 */
const personOnly = createMiddleware<Vars>(async (c, next) => {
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
      accounts: available ? await listAccounts(await owner(c)) : [],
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

  team.post('/accounts', zv('json', keyBody), async (c) =>
    c.json(await connectAccount(await owner(c), c.req.valid('json').key, deps)),
  )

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
    await disconnectAccount(await owner(c), c.req.param('id'))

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
