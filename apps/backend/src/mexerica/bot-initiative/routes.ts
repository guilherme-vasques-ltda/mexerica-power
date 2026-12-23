// `/mexerica-initiative` (MEP-1769): whether each of a person's Bots may start a conversation, the
// hours it keeps quiet, what it decided lately, and a test that sends nothing.
import { Hono } from 'hono'
import { z } from 'zod'

import { getConversationBySessionId } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { ownedBot } from '@/mexerica/bot-storage/access'
import { DEFAULT_PREFERENCES, minuteOfDay, validTimeZone } from '@/mexerica/berga/brief-policy'
import { isBerga } from '@/mexerica/berga/marker'
import { requireKeyOwner } from '@/mexerica/voice/key-owner'
import { accountDeletionRequested } from '@/mexerica/voice/key-store'

import { liveLook, rehearse, roomOf } from './look'
import { MAX_ASKS_PER_BOT, MAX_IGNORED, MAX_PER_BOT, MAX_PER_PERSON } from './policy'
import { readInitiative, saveInitiative } from './store'

import type { LookDeps } from './look'
import type { Initiative, InitiativeChoice } from './store'
import type { AuthedEnv, OwnedBot } from '@/mexerica/bot-storage/access'
import type { Context, MiddlewareHandler } from 'hono'

type Ctx = Context<AuthedEnv>

export type InitiativeRouteDeps = {
  ownedBot: (c: Ctx, botId: string) => Promise<OwnedBot | null>
  /** An account being deleted keeps no choice, even one made while the request was. */
  deletionPending: (userId: string) => Promise<boolean>
  look: LookDeps
}

const liveDeps: InitiativeRouteDeps = {
  ownedBot,
  deletionPending: accountDeletionRequested,
  look: liveLook,
}

const change = z
  .object({
    enabled: z.boolean().optional(),
    quietStart: minuteOfDay.optional(),
    quietEnd: minuteOfDay.optional(),
    timeZone: z.string().min(1).max(64).refine(validTimeZone, 'Unknown time zone'),
  })
  .strict()

const unavailable = () =>
  new AppError(409, 'initiative_unavailable', 'This Bot has no private chat with you to speak in')

export function presentInitiative(row: Initiative | null, available: boolean, deleting: boolean) {
  const { quietStart, quietEnd } = row ?? DEFAULT_PREFERENCES

  return {
    version: 1,
    available,
    /** Why it is not available, when the account is being deleted. */
    deletionPending: deleting,
    enabled: row?.enabled ?? false,
    quietStart,
    quietEnd,
    timeZone: row?.timeZone ?? null,
    turnedOffAt: row?.turnedOffAt?.toISOString() ?? null,
    limits: {
      perBot: MAX_PER_BOT,
      perPerson: MAX_PER_PERSON,
      asksPerBot: MAX_ASKS_PER_BOT,
      ignored: MAX_IGNORED,
    },
    decisions: (row?.decisions ?? [])
      .map(({ at, result, kind, reason }) => ({
        at: at.toISOString(),
        result,
        kind,
        reason: reason ?? null,
      }))
      .reverse(),
  }
}

/** `signedIn` is the server's own sign-in check, handed in where the routes are mounted. */
export function createInitiativeRoutes(
  signedIn: MiddlewareHandler<AuthedEnv>,
  deps: InitiativeRouteDeps = liveDeps,
) {
  const app = new Hono<AuthedEnv>()
  const botOf = async (c: Ctx): Promise<InitiativeChoice> => {
    const bot = await deps.ownedBot(c, c.req.param('botId') ?? '')

    // Berga speaks by rules of her own.
    if (!bot || bot.archived || isBerga(await getConversationBySessionId(bot.botId)))
      throw new AppError(404, 'not_found', 'Bot not found')

    return { userId: bot.userId, teamId: bot.teamId, botId: bot.botId }
  }

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    await next()
  })
  // Only the person decides who may write to them: never a Bot, its token or a task.
  app.use('*', signedIn, requireKeyOwner)

  app.get('/bots/:botId', async (c) => {
    const bot = await botOf(c)
    const [row, room, deleting] = await Promise.all([
      readInitiative(bot),
      roomOf(bot),
      deps.deletionPending(bot.userId),
    ])

    return c.json(presentInitiative(row, Boolean(room), deleting))
  })

  app.put('/bots/:botId', async (c) => {
    const bot = await botOf(c)
    const parsed = change.safeParse(await c.req.json().catch(() => null))

    if (!parsed.success) throw new AppError(422, 'invalid_input', 'Invalid choice')
    const deleting = await deps.deletionPending(bot.userId)

    // It can still be turned off, but nothing new is kept.
    if (deleting && parsed.data.enabled !== false)
      throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
    const available = Boolean(await roomOf(bot))

    if (parsed.data.enabled && !available) throw unavailable()

    const saved = await saveInitiative(bot, parsed.data, deps.look.now(), !deleting)

    return c.json(presentInitiative(saved, available, deleting))
  })

  app.post('/bots/:botId/test', async (c) => {
    const row = await readInitiative(await botOf(c))

    if (!row?.enabled)
      throw new AppError(409, 'initiative_off', 'Turn this on for the Bot before testing it')
    const tried = await rehearse(row, deps.look)

    if (tried.result === 'unavailable') throw unavailable()

    return c.json({ version: 1, ...tried })
  })

  return app
}
