// Transcription of received media (MEP-191), announced on /agent/mexerica-transcription/capabilities.
// An app asks before showing anything; a server without it answers {} and the app shows nothing new.
import { randomUUID } from 'node:crypto'

import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'

import { config } from '@/config'
import { decryptLinearSecret, encryptLinearSecret } from '@/lib/byos/secrets'
import { AppError } from '@/lib/errors'
import { accountDeletionRequested, deleteAllVoiceKeys } from '@/mexerica/voice/key-store'
import { canSeal, voiceKeyView } from '@/mexerica/voice/keys'
import { requireKeyOwner } from '@/mexerica/voice/key-owner'

import { unconfirmOwnerBots } from './bot-settings'
import { addBotToolRoutes } from './bot-tools-routes'
import { mongoTranscriptionKeyStore, startCandidateSweep } from './key-store'
import { transcriptionCapabilities } from './capabilities'
import { checkDeepgramKey } from './deepgram'
import { checkTranscriptionKey, transcriptionKeyText } from './keys'
import { checkTranslationKey } from './mamute-translations'
import { addPreferenceRoutes } from './preference-routes'
import { offeredProviders, TRANSCRIPTION_PROVIDERS } from './preferences'
import { monthUsage } from './usage'
import { monthChars } from './translation-usage'

import type { PreferenceStore } from './preference-routes'
import type { TranscriptionProvider } from './preferences'

import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { AuthVariables } from '@/middleware/auth'
import type { StagedKeyStore } from '@/mexerica/voice/keys'
import type { VoiceRouteDeps } from '@/mexerica/voice/routes'

export { transcriptionCapabilities }
export type { TranscriptionCapabilities } from './capabilities'

/** The vault, its sealer and the provider, shared with the voice keys. */
export type TranscriptionKeyDeps = Pick<
  VoiceRouteDeps,
  'sealer' | 'upstream' | 'now' | 'deletionPending' | 'removeAll'
> & {
  store: StagedKeyStore
  /** Called once the person's key was saved or removed, so their bots' media are sent again. */
  keyChanged?: (userId: string) => Promise<void>
  monthUsage?: typeof monthUsage
  monthChars?: typeof monthChars
  preferences?: PreferenceStore
}

/** Key checks one person may run per hour; each one is a call to the provider. */
export const TRANSCRIPTION_KEY_CHECKS_PER_HOUR = 30
const HOUR_MS = 60 * 60 * 1000
/** How long a key being saved may wait for its confirmation before the database drops it. */
const STAGED_KEY_TTL_MS = 10 * 60 * 1000

const sweptStore = () => {
  const store = mongoTranscriptionKeyStore()

  startCandidateSweep(store)

  return store
}

const defaultDeps = (): TranscriptionKeyDeps => ({
  store: sweptStore(),
  sealer: { seal: encryptLinearSecret, open: decryptLinearSecret },
  upstream: fetch,
  now: () => new Date(),
  deletionPending: accountDeletionRequested,
  removeAll: deleteAllVoiceKeys,
  keyChanged: unconfirmOwnerBots,
})

export function createTranscriptionRoutes(
  settings: () => MexericaTranscriptionSettings = () => config.mexericaTranscription,
  deps: TranscriptionKeyDeps = defaultDeps(),
) {
  const app = new Hono<{ Variables: AuthVariables }>()
  const base = '/mexerica-transcription'
  const refuseDeleted = async (userId: string): Promise<never> => {
    await deps.removeAll(userId)
    throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
  }
  const requireKeys = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
    if (!settings().enabled || !canSeal(deps.sealer)) {
      throw new AppError(404, 'not_found', 'Transcription is not available')
    }
    if (await deps.deletionPending(c.get('userId'))) await refuseDeleted(c.get('userId'))
    await next()
  })
  const check = async (userId: string, key: string, provider: TranscriptionProvider) => {
    const bucket = `transcription-key-check:${userId}`

    if (!(await deps.store.reserve(bucket, TRANSCRIPTION_KEY_CHECKS_PER_HOUR, HOUR_MS))) {
      throw new AppError(
        429,
        'transcription_key_checks_limited',
        'Too many key checks; try again later',
      )
    }

    return provider === 'deepgram'
      ? checkDeepgramKey(key, deps.upstream)
      : checkTranscriptionKey(settings().apiUrl, key, deps.upstream)
  }
  // Told apart from the key's state: a key without translation balance still transcribes.
  const translationCheck = async (key: string, provider: TranscriptionProvider) =>
    provider === 'mamute' && settings().translation
      ? {
          translation: { status: await checkTranslationKey(settings().apiUrl, key, deps.upstream) },
        }
      : {}

  app.use(`${base}/*`, async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })

  app.get(`${base}/capabilities`, (c) =>
    c.json(transcriptionCapabilities(settings(), canSeal(deps.sealer), offeredProviders())),
  )

  // The person's managed minutes this month; nothing where the operator offers no managed service.
  app.get(`${base}/usage`, requireKeyOwner, async (c) => {
    const current = settings()

    if (!current.enabled || !current.managedKey) return c.json({})
    const usage = await (deps.monthUsage ?? monthUsage)(c.get('userId'), current, deps.now())
    const full = usage.usedMinutes + usage.reservedMinutes >= usage.limitMinutes
    const chars =
      current.translation &&
      (await (deps.monthChars ?? monthChars)(c.get('userId'), current.translation, deps.now()))
    const charsFull = chars && chars.usedChars + chars.reservedChars >= chars.limitChars

    return c.json({
      usage: { ...usage, ...(full ? { code: 'transcription_quota_exceeded' } : {}) },
      ...(chars && {
        translation: { ...chars, ...(charsFull ? { code: 'translation_quota_exceeded' } : {}) },
      }),
    })
  })

  // Seeing and removing the saved key only needs the person's own sign-in, so it can always be
  // removed, with transcription off. No provider is called.
  app.get(`${base}/keys`, requireKeyOwner, async (c) => {
    const userId = c.get('userId')

    if (await deps.deletionPending(userId)) await refuseDeleted(userId)
    const stored = await Promise.all(
      TRANSCRIPTION_PROVIDERS.map((provider) => deps.store.get(userId, provider)),
    )

    return c.json({ keys: stored.flatMap((entry) => (entry ? [voiceKeyView(entry)] : [])) })
  })
  for (const provider of TRANSCRIPTION_PROVIDERS) addKeyRoutes(provider)
  addPreferenceRoutes(app, base, settings, deps)
  addBotToolRoutes(app, base, settings, deps.now)

  return app

  function addKeyRoutes(provider: TranscriptionProvider) {
    const keyPath = `${base}/keys/${provider}`
    // Saving or testing a key for a provider the operator does not offer is refused; removing it is not.
    const requireOffered = createMiddleware<{ Variables: AuthVariables }>(async (_c, next) => {
      if (!offeredProviders().includes(provider)) {
        throw new AppError(
          404,
          'transcription_provider_unavailable',
          'This provider is not offered',
        )
      }
      await next()
    })

    app.delete(keyPath, requireKeyOwner, async (c) => {
      await deps.store.remove(c.get('userId'), provider)
      await deps.keyChanged?.(c.get('userId'))

      return c.body(null, 204)
    })

    app.put(keyPath, requireKeyOwner, requireOffered, requireKeys, async (c) => {
      const userId = c.get('userId')
      const body = (await c.req.json().catch(() => null)) as { key?: unknown } | null
      const key = transcriptionKeyText(body?.key)
      const secret = deps.sealer.seal(key)

      if ((await check(userId, key, provider)) === 'invalid') {
        throw new AppError(422, 'transcription_key_invalid', 'The provider did not accept this key')
      }
      const now = deps.now()
      const entry = {
        userId,
        provider,
        secret,
        revision: randomUUID(),
        last4: key.slice(-4),
        status: 'ok' as const,
        checkedAt: now,
        updatedAt: now,
      }

      // Staged first: until confirmed nobody reads it and the database drops it on its own, so a
      // deletion that lands meanwhile, or a failure right here, never leaves a usable key behind.
      await deps.store.stage(entry, new Date(now.getTime() + STAGED_KEY_TTL_MS))
      if (await deps.deletionPending(userId)) await refuseDeleted(userId)
      if (!(await deps.store.confirm(userId, provider, entry.revision))) {
        throw new AppError(409, 'transcription_key_changed', 'The key changed while it was saved')
      }
      await deps.keyChanged?.(userId)

      return c.json({ key: voiceKeyView(entry), ...(await translationCheck(key, provider)) })
    })

    app.post(`${keyPath}/test`, requireKeyOwner, requireOffered, requireKeys, async (c) => {
      const userId = c.get('userId')
      const stored = await deps.store.get(userId, provider)

      if (!stored) {
        throw new AppError(404, 'transcription_key_missing', 'No transcription key saved')
      }
      const key = deps.sealer.open(stored.secret)
      const status = await check(userId, key, provider)
      const checkedAt = deps.now()

      if (!(await deps.store.mark(userId, provider, stored.revision, status, checkedAt))) {
        const current = await deps.store.get(userId, provider)

        if (!current) {
          throw new AppError(404, 'transcription_key_missing', 'No transcription key saved')
        }

        return c.json({ key: voiceKeyView(current) })
      }

      return c.json({
        key: voiceKeyView({ ...stored, status, checkedAt }),
        ...(status === 'ok' ? await translationCheck(key, provider) : {}),
      })
    })
  }
}
