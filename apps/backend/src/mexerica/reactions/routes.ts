// The reactions as Mexerica runs them: announced on /agent/mexerica-reactions/capabilities
// behind MEXERICA_REACTIONS, the Nuphos reaction routes closed while it is off, and each
// person's switch for the bot's reactions and emoji. An app asks before showing any of it;
// a server without them answers 404 and the app shows no reactions.
import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { mongoReactionPreferenceStore } from './preference-store'
import { botReactionMode } from './settings'

import type { ReactionPreferenceStore } from './preference-store'
import type { AuthVariables } from '@/middleware/auth'
import type { MiddlewareHandler } from 'hono'

export type ReactionRouteDeps = {
  enabled: () => boolean
  store: () => ReactionPreferenceStore
}

const liveDeps: ReactionRouteDeps = {
  enabled: () => config.mexericaReactions.enabled,
  store: mongoReactionPreferenceStore,
}

/** The path of the Nuphos reaction routes, for the gate. */
export const NUPHOS_REACTION_PATH = '/conversations/:sessionId/messages/:messageId/reactions/*'

/** What this server supports, each key present only when on: an old app reads none of them. */
export function reactionCapabilities(enabled: boolean) {
  return enabled ? { reactions: true, botReactionsSetting: true } : {}
}

function unavailable(): never {
  throw new AppError(404, 'mexerica_reactions_disabled', 'This server does not support this')
}

/**
 * Keeps the Nuphos reaction routes closed while MEXERICA_REACTIONS is off. A bot's agent
 * token or run may not react while its owner has the bot's reactions off.
 */
export function reactionRoutesGate(
  enabled: () => boolean = liveDeps.enabled,
  botReactionsOn: (userId: string) => Promise<boolean> = async (userId) =>
    (await botReactionMode(userId)) === 'on',
): MiddlewareHandler<{ Variables: AuthVariables }> {
  return async (c, next) => {
    if (!enabled()) unavailable()
    const bot = c.get('cliToken')?.kind === 'agent' || c.get('agentRun')

    if (bot && !(await botReactionsOn(c.get('userId'))))
      throw new AppError(403, 'bot_reactions_off', 'The bot’s reactions are turned off')
    await next()
  }
}

/** The switch is the person's own: set in the app, never by a token or a bot run. */
const requireSignedInPerson = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
  if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun'))
    throw new AppError(403, 'session_required', 'Sign in to the app to change this')
  await next()
})

const preferenceBody = z.object({ botReactions: z.boolean() }).strict()

export function createReactionRoutes(deps: ReactionRouteDeps = liveDeps) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.get('/mexerica-reactions/capabilities', (c) => c.json(reactionCapabilities(deps.enabled())))

  app.get('/mexerica-reactions/preference', requireSignedInPerson, async (c) => {
    if (!deps.enabled()) unavailable()

    return c.json({ botReactions: await deps.store().botReactions(c.get('userId')) })
  })

  app.put('/mexerica-reactions/preference', requireSignedInPerson, async (c) => {
    if (!deps.enabled()) unavailable()
    const body = preferenceBody.safeParse(await c.req.json().catch(() => null))

    if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid request')
    await deps.store().setBotReactions(c.get('userId'), body.data.botReactions)

    return c.json({ botReactions: body.data.botReactions })
  })

  return app
}
