import { AppError } from '@/lib/errors'

import { accountDeletionRequested } from '../key-store'
import { voicePreferenceCollection } from '../speech-voices'
import { GEMINI_TERMS_VERSION } from './protocol'

import type { AuthVariables } from '@/middleware/auth'
import type { Hono, MiddlewareHandler } from 'hono'

/**
 * Google's terms for a Gemini key: on the free tier it may use what is said to improve its
 * products, human review included; on the paid tier it does not. Each person accepts them once
 * before the server carries their first Gemini call, and again when this version changes. The apps
 * show the text in every language; the server keeps only the version and when it was accepted.
 */

export type GeminiTermsStore = {
  /** The version the person accepted, or null. */
  accepted(userId: string): Promise<number | null>
  accept(userId: string, version: number): Promise<void>
}

/**
 * Kept beside the person's read-aloud choices, so the account's deletion removes it with them. An
 * acceptance written while the deletion is asked for removes itself, as a saved choice does.
 */
export function mongoTermsStore(
  field: 'geminiTerms' | 'museTerms',
  deletionRequested = accountDeletionRequested,
): GeminiTermsStore {
  return {
    accepted: async (userId) =>
      (
        await voicePreferenceCollection().findOne({ _id: userId }, { projection: { [field]: 1 } })
      )?.[field]?.version ?? null,
    accept: async (userId, version) => {
      await voicePreferenceCollection().updateOne(
        { _id: userId },
        { $set: { [field]: { version, acceptedAt: new Date() }, updatedAt: new Date() } },
        { upsert: true },
      )
      if (!(await deletionRequested(userId))) return
      await voicePreferenceCollection().deleteOne({ _id: userId })
      throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
    },
  }
}

export const mongoGeminiTermsStore = (deletionRequested = accountDeletionRequested) =>
  mongoTermsStore('geminiTerms', deletionRequested)

/** Refuses a Gemini call from a person who has not accepted the current terms. */
export async function requireGeminiTerms(terms: GeminiTermsStore, userId: string) {
  if ((await terms.accepted(userId)) !== GEMINI_TERMS_VERSION)
    throw new AppError(
      409,
      'voice_gemini_terms_required',
      "Accept Google's terms for Gemini calls first",
    )
}

/** Reads and records the person's acceptance: only the current version can be accepted. */
export function mountGeminiTerms(
  app: Hono<{ Variables: AuthVariables }>,
  guard: MiddlewareHandler<{ Variables: AuthVariables }>,
  terms: GeminiTermsStore,
) {
  app.get('/relay/gemini-terms', guard, async (c) =>
    c.json({
      version: GEMINI_TERMS_VERSION,
      accepted: (await terms.accepted(c.get('userId'))) === GEMINI_TERMS_VERSION,
    }),
  )
  app.put('/relay/gemini-terms', guard, async (c) => {
    const body = (await c.req.json().catch(() => null)) as { version?: unknown } | null

    if (body?.version !== GEMINI_TERMS_VERSION)
      throw new AppError(409, 'voice_gemini_terms_changed', 'These terms changed; read them again')
    await terms.accept(c.get('userId'), GEMINI_TERMS_VERSION)

    return c.json({ version: GEMINI_TERMS_VERSION, accepted: true })
  })
}
