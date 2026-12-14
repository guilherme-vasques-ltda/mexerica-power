import { AppError } from '@/lib/errors'

import { accountDeletionRequested } from '../key-store'
import { voicePreferenceCollection } from '../speech-voices'

import { GEMINI_BOT_VERSION } from './protocol'

import type { AuthVariables } from '@/middleware/auth'
import type { Hono, MiddlewareHandler } from 'hono'

/**
 * Whether a person lets a Gemini call reach their Bot. With it, what they ask goes to the Bot and
 * the Bot's answers, which may quote the conversation, files and tool results, go to Google; on
 * Google's free tier that content may be used to improve its products, human review included. It
 * is a choice of its own, never implied by Google's terms for a call (gemini-terms.ts): until the
 * person allows this version, a Gemini call only talks and nothing of the Bot leaves. The apps
 * show the text; the server keeps the version, the choice and when it was made.
 */

export type GeminiBotChoice = { version: number; allowed: boolean }

export type GeminiBotStore = {
  /** What the person chose, or null when they never did. */
  chosen(userId: string): Promise<GeminiBotChoice | null>
  choose(userId: string, choice: GeminiBotChoice): Promise<void>
}

/** Kept beside the person's other voice choices, so the account's deletion removes it with them. */
export function mongoGeminiBotStore(deletionRequested = accountDeletionRequested): GeminiBotStore {
  return {
    chosen: async (userId) => {
      const saved = (
        await voicePreferenceCollection().findOne({ _id: userId }, { projection: { geminiBot: 1 } })
      )?.geminiBot

      return saved ? { version: saved.version, allowed: saved.allowed } : null
    },
    choose: async (userId, choice) => {
      await voicePreferenceCollection().updateOne(
        { _id: userId },
        { $set: { geminiBot: { ...choice, decidedAt: new Date() }, updatedAt: new Date() } },
        { upsert: true },
      )
      if (!(await deletionRequested(userId))) return
      await voicePreferenceCollection().deleteOne({ _id: userId })
      throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
    },
  }
}

/** Only a yes to the current version counts; an older yes, a no and no choice are all a no. */
export async function geminiBotAllowed(store: GeminiBotStore, userId: string): Promise<boolean> {
  const choice = await store.chosen(userId)

  return choice?.version === GEMINI_BOT_VERSION && choice.allowed
}

/** Whether a call may still reach the Bot: always for GPT-Live, by the person's choice for Gemini. */
export const reachesBot = async (
  store: GeminiBotStore,
  ticket: { provider: string; userId: string; bot?: true },
) =>
  ticket.provider === 'openai' ||
  (ticket.bot === true && (await geminiBotAllowed(store, ticket.userId)))

/**
 * Reads and records the choice: only the current version can be answered, with a plain yes or no.
 * With the server switch off the routes answer as on a server without them, and keep nothing.
 */
export function mountGeminiBot(
  app: Hono<{ Variables: AuthVariables }>,
  guard: MiddlewareHandler<{ Variables: AuthVariables }>,
  store: GeminiBotStore,
  released: boolean,
) {
  const open: MiddlewareHandler<{ Variables: AuthVariables }> = async (_c, next) => {
    if (!released) throw new AppError(404, 'not_found', 'Not found')
    await next()
  }

  app.get('/relay/gemini-bot', guard, open, async (c) => {
    const choice = await store.chosen(c.get('userId'))
    const current = choice?.version === GEMINI_BOT_VERSION

    return c.json({
      version: GEMINI_BOT_VERSION,
      decided: current,
      allowed: current && choice.allowed,
    })
  })
  app.put('/relay/gemini-bot', guard, open, async (c) => {
    const body = (await c.req.json().catch(() => null)) as {
      version?: unknown
      allowed?: unknown
    } | null

    if (typeof body?.allowed !== 'boolean')
      throw new AppError(400, 'invalid_request', 'Say whether Gemini calls may reach the Bot')
    if (body.version !== GEMINI_BOT_VERSION)
      throw new AppError(409, 'voice_gemini_bot_changed', 'This choice changed; read it again')
    await store.choose(c.get('userId'), { version: GEMINI_BOT_VERSION, allowed: body.allowed })

    return c.json({ version: GEMINI_BOT_VERSION, decided: true, allowed: body.allowed })
  })
}
