import { AppError } from '@/lib/errors'

import { MUSE_TERMS_VERSION, dictationUnavailable } from './dictation'
import { mongoTermsStore } from './relay/gemini-terms'
import { voicePreferenceCollection } from './speech-voices'

import type { GeminiTermsStore } from './relay/gemini-terms'
import type { VoiceApp } from './routes'
import type { MiddlewareHandler } from 'hono'

export type MuseTermsStore = GeminiTermsStore & { revoke(userId: string): Promise<void> }

export function mongoMuseTermsStore(): MuseTermsStore {
  return {
    ...mongoTermsStore('museTerms'),
    revoke: async (userId) => {
      await voicePreferenceCollection().updateOne({ _id: userId }, { $unset: { museTerms: '' } })
    },
  }
}

export const MUSE_TERMS_PATH = '/dictation/muse-terms'

const termsChanged = () =>
  new AppError(409, 'voice_muse_terms_changed', 'This notice changed; read it again')

/** Refuses a Muse dictation from a person who has not accepted the current notice. */
export async function requireMuseTerms(terms: MuseTermsStore, userId: string, version: unknown) {
  if (version !== String(MUSE_TERMS_VERSION)) throw termsChanged()
  if ((await terms.accepted(userId)) !== MUSE_TERMS_VERSION)
    throw new AppError(409, 'voice_muse_terms_required', 'Accept the notice about Meta first')
}

/** Reads and records the person's acceptance: only the current version can be accepted. */
export function mountMuseTerms(
  app: VoiceApp,
  guard: MiddlewareHandler,
  offered: () => boolean,
  terms: MuseTermsStore,
) {
  app.get(MUSE_TERMS_PATH, guard, async (c) => {
    if (!offered()) throw dictationUnavailable()

    return c.json({
      version: MUSE_TERMS_VERSION,
      accepted: (await terms.accepted(c.get('userId'))) === MUSE_TERMS_VERSION,
    })
  })
  app.put(MUSE_TERMS_PATH, guard, async (c) => {
    if (!offered()) throw dictationUnavailable()
    const body = (await c.req.json().catch(() => null)) as { version?: unknown } | null

    if (body?.version !== MUSE_TERMS_VERSION) throw termsChanged()
    await terms.accept(c.get('userId'), MUSE_TERMS_VERSION)

    return c.json({ version: MUSE_TERMS_VERSION, accepted: true })
  })
}

export function mountMuseTermsRevocation(
  app: VoiceApp,
  terms: MuseTermsStore,
  authenticate: MiddlewareHandler,
  person: MiddlewareHandler,
) {
  app.delete(MUSE_TERMS_PATH, authenticate, person, async (c) => {
    await terms.revoke(c.get('userId'))

    return c.json({ version: MUSE_TERMS_VERSION, accepted: false })
  })
}
