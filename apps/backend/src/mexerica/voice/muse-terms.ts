import { AppError } from '@/lib/errors'

import { MUSE_TERMS_VERSION } from './dictation'

import type { GeminiTermsStore } from './relay/gemini-terms'
import type { VoiceApp } from './routes'
import type { MiddlewareHandler } from 'hono'

/**
 * The notice a person accepts before their first Muse dictation: the audio goes to Meta, under its
 * terms; Muse is a standard model there, while a key that came with a Meta coding subscription is
 * in contributor mode by default. The apps show the text in every language; the server keeps only
 * the version and when it was accepted.
 */
export type MuseTermsStore = GeminiTermsStore

/** Refuses a Muse dictation from a person who has not accepted the current notice. */
export async function requireMuseTerms(terms: MuseTermsStore, userId: string) {
  if ((await terms.accepted(userId)) !== MUSE_TERMS_VERSION)
    throw new AppError(409, 'voice_muse_terms_required', 'Accept the notice about Meta first')
}

/** Reads and records the person's acceptance: only the current version can be accepted. */
export function mountMuseTerms(
  app: VoiceApp,
  guard: MiddlewareHandler,
  terms: MuseTermsStore,
) {
  app.get('/dictation/muse-terms', guard, async (c) =>
    c.json({
      version: MUSE_TERMS_VERSION,
      accepted: (await terms.accepted(c.get('userId'))) === MUSE_TERMS_VERSION,
    }),
  )
  app.put('/dictation/muse-terms', guard, async (c) => {
    const body = (await c.req.json().catch(() => null)) as { version?: unknown } | null

    if (body?.version !== MUSE_TERMS_VERSION)
      throw new AppError(409, 'voice_muse_terms_changed', 'This notice changed; read it again')
    await terms.accept(c.get('userId'), MUSE_TERMS_VERSION)

    return c.json({ version: MUSE_TERMS_VERSION, accepted: true })
  })
}
