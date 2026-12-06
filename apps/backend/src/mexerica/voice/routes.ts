import { randomUUID } from 'node:crypto'

import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'

import { config } from '@/config'
import { decryptLinearSecret, encryptLinearSecret } from '@/lib/byos/secrets'
import { AppError } from '@/lib/errors'
import { requireAuth } from '@/middleware/auth/core'

import { VOICE_IMPLEMENTED, voiceCapabilities } from './capabilities'
import { requireVoiceConsent, savedConsent } from './consent'
import { accountDeletionPending, deleteAllVoiceKeys, mongoVoiceKeyStore } from './key-store'
import { canSeal, checkVoiceKey, voiceKeyText, voiceKeyView, voiceProvider } from './keys'
import { openProviderSocket } from './provider-socket'
import { mountRealtimeRoutes } from './realtime-routes'
import { SPEECH_MAX_AUDIO_BYTES, speechText, synthesize } from './speech'
import { mongoSpeechChoiceStore, speechChoiceFor, speechVoiceRoutes } from './speech-voices'
import { transcribe } from './transcription'
import {
  recordingChecked,
  recordingOf,
  transcriptionBodyLimit,
  transcriptionQuotaFor,
  transcriptionPrompt,
} from './transcription-upload'

import type { VoiceProvider } from './capabilities'
import type { VoiceConsent } from './consent'
import type { StoredVoiceKey, Upstream, VoiceKeySealer, VoiceKeyStore } from './keys'
import type { SpeechChoiceStore } from './speech-voices'
import type { MexericaVoiceSettings } from '@/config/mexerica-voice'
import type { AuthVariables } from '@/middleware/auth'

/** Only a person signed in to an app; a CLI token, a Bot or a task's run token cannot. */
export const requireVoicePerson = createMiddleware<{ Variables: AuthVariables }>(
  async (c, next) => {
    if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun')) {
      throw new AppError(403, 'session_required', 'Open the app to use voice')
    }
    await next()
  },
)

/**
 * The person themself: an app session or their own personal CLI token. A Bot, a Bot's token or a
 * task cannot, so only the person sees or removes their saved keys.
 */
export const requireKeyOwner = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
  const cli = c.get('cliToken')
  const own = cli
    ? cli.kind === 'personal' && !cli.botSessionId && !c.get('agentRun')
    : Boolean(c.get('sessionId')) && !c.get('agentRun')

  if (!own) throw new AppError(403, 'session_required', 'Open the app to use voice')
  await next()
})

export type VoiceRouteDeps = {
  store: VoiceKeyStore
  /** Each person's read-aloud model and voice per provider. */
  choices: SpeechChoiceStore
  /** The same sealer and key as the personal Google and Linear credentials. */
  sealer: VoiceKeySealer
  upstream: Upstream
  openProviderSocket: typeof openProviderSocket
  now: () => Date
  consented: VoiceConsent
  /** What this build offers; tests of the read-aloud code kept off turn it on here. */
  implemented: typeof VOICE_IMPLEMENTED
  /** An account being deleted keeps no voice key, even one saved while the request was made. */
  deletionPending: (userId: string) => Promise<boolean>
  removeAll: (userId: string) => Promise<void>
}

/** Key checks one person may run per hour; each one is a call to the provider. */
export const VOICE_KEY_CHECKS_PER_HOUR = 30
/** Read-aloud requests one person may send per hour, each billed to their own key. */
export const VOICE_SPEECH_PER_HOUR = 300
/** Dictations one person may send to a provider per hour. */
export const VOICE_TRANSCRIPTIONS_PER_HOUR = 300
const HOUR_MS = 60 * 60 * 1000

const defaultDeps = (): VoiceRouteDeps => ({
  store: mongoVoiceKeyStore(),
  choices: mongoSpeechChoiceStore(),
  sealer: { seal: encryptLinearSecret, open: decryptLinearSecret },
  upstream: fetch,
  openProviderSocket,
  now: () => new Date(),
  consented: savedConsent,
  implemented: VOICE_IMPLEMENTED,
  deletionPending: accountDeletionPending,
  removeAll: deleteAllVoiceKeys,
})

export function createMexericaVoiceRoutes(
  settings: MexericaVoiceSettings = config.mexericaVoice,
  deps: VoiceRouteDeps = defaultDeps(),
) {
  const app = new Hono<{ Variables: AuthVariables }>()
  const requireEnabled = createMiddleware(async (_c, next) => {
    if (!settings.enabled) throw new AppError(404, 'not_found', 'Voice is not available')
    await next()
  })
  const providerOf = (value: string): VoiceProvider => {
    if (!voiceProvider(value)) throw new AppError(404, 'not_found', 'Unknown voice provider')

    return value
  }
  const refuseDeleted = async (userId: string): Promise<never> => {
    await deps.removeAll(userId)
    throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
  }
  const check = async (userId: string, provider: VoiceProvider, key: string) => {
    if (!(await deps.store.reserve(`key-check:${userId}`, VOICE_KEY_CHECKS_PER_HOUR, HOUR_MS))) {
      throw new AppError(429, 'voice_key_checks_limited', 'Too many key checks; try again later')
    }

    return checkVoiceKey(provider, key, deps.upstream)
  }
  const markIfRefused = (stored: StoredVoiceKey) => async (error: unknown) => {
    if ((error as { code?: unknown }).code === 'voice_key_invalid') {
      await deps.store.mark(stored.userId, stored.provider, stored.revision, 'invalid', deps.now())
    }
    throw error
  }

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })
  // Seeing and removing saved keys only needs the person's own sign-in, so a key can always be
  // removed, from the apps or the CLI, with voice off or consent withdrawn. No provider is called.
  app.get('/keys', requireAuth, requireKeyOwner, async (c) => {
    if (await deps.deletionPending(c.get('userId'))) await refuseDeleted(c.get('userId'))

    const keys = await deps.store.list(c.get('userId'))

    return c.json({
      keys: keys.filter((entry) => voiceProvider(entry.provider)).map(voiceKeyView),
    })
  })
  app.delete('/keys/:provider', requireAuth, requireKeyOwner, async (c) => {
    await deps.store.remove(c.get('userId'), providerOf(c.req.param('provider')))

    return c.body(null, 204)
  })
  app.use('*', requireAuth, requireVoicePerson, requireVoiceConsent(deps.consented))
  const refuseWhileDeleting = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
    if (await deps.deletionPending(c.get('userId'))) await refuseDeleted(c.get('userId'))
    await next()
  })

  for (const path of ['/keys/*', '/speech', '/realtime/*', '/speech/*', '/transcription'])
    app.use(path, refuseWhileDeleting)

  const offer = () =>
    voiceCapabilities(
      settings,
      canSeal(deps.sealer) ? deps.implemented : { ...deps.implemented, keys: [] },
      deps.now(),
    )

  app.get('/capabilities', (c) => {
    const voice = offer()

    return c.json(voice ? { voice } : {})
  })
  app.route(
    '/speech/voices',
    speechVoiceRoutes(() => offer()?.speechVoices ?? [], providerOf, deps.choices),
  )

  app.put('/keys/:provider', requireEnabled, async (c) => {
    const userId = c.get('userId')
    const provider = providerOf(c.req.param('provider'))
    const body = (await c.req.json().catch(() => null)) as { key?: unknown } | null
    const key = voiceKeyText(body?.key)
    const secret = deps.sealer.seal(key)

    if ((await check(userId, provider, key)) === 'invalid') {
      throw new AppError(422, 'voice_key_invalid', 'The provider did not accept this key')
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

    if (await deps.deletionPending(userId)) await refuseDeleted(userId)
    await deps.store.put(entry)
    // The deletion request may have landed while the provider checked the key.
    if (await deps.deletionPending(userId)) await refuseDeleted(userId)

    return c.json({ key: voiceKeyView(entry) })
  })

  app.post('/keys/:provider/test', requireEnabled, async (c) => {
    const userId = c.get('userId')
    const provider = providerOf(c.req.param('provider'))
    const stored = await deps.store.get(userId, provider)

    if (!stored) throw new AppError(404, 'voice_key_missing', 'No key saved for this provider')
    const status = await check(userId, provider, deps.sealer.open(stored.secret))
    const checkedAt = deps.now()

    if (!(await deps.store.mark(userId, provider, stored.revision, status, checkedAt))) {
      const current = await deps.store.get(userId, provider)

      if (!current) throw new AppError(404, 'voice_key_missing', 'No key saved for this provider')

      return c.json({ key: voiceKeyView(current) })
    }

    return c.json({ key: voiceKeyView({ ...stored, status, checkedAt }) })
  })

  /** Reads text aloud with the person's own key; the audio is handed straight back, never kept. */
  app.post('/speech', requireEnabled, async (c) => {
    if (!settings.tts) throw new AppError(404, 'not_found', 'Read aloud is not available')
    const userId = c.get('userId')
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
    const provider = providerOf(typeof body?.provider === 'string' ? body.provider : '')

    if (!offer()?.tts.includes(provider))
      throw new AppError(404, 'not_found', 'Read aloud is not available')
    const text = speechText(body?.text)
    const stored = await deps.store.get(userId, provider)

    if (stored?.status !== 'ok') {
      throw new AppError(409, 'voice_key_missing', 'Save a working key for this provider first')
    }
    const choice = await speechChoiceFor(deps.choices, userId, provider, body)

    if (!(await deps.store.reserve(`speech:${userId}`, VOICE_SPEECH_PER_HOUR, HOUR_MS))) {
      throw new AppError(
        429,
        'voice_speech_limited',
        'Too many read-aloud requests; try again later',
      )
    }
    const audio = await synthesize(
      provider,
      deps.sealer.open(stored.secret),
      text,
      deps.upstream,
      c.req.raw.signal,
      SPEECH_MAX_AUDIO_BYTES,
      choice,
    ).catch(markIfRefused(stored))

    return c.body(audio.body, 200, { 'Content-Type': audio.type, 'Cache-Control': 'no-store' })
  })

  mountRealtimeRoutes(app, settings, deps)
  const transcriptionQuota = transcriptionQuotaFor(settings.stt, (userId) =>
    deps.store.reserve(`transcription:${userId}`, VOICE_TRANSCRIPTIONS_PER_HOUR, HOUR_MS),
  )

  app.post(
    '/transcription',
    requireEnabled,
    transcriptionQuota,
    transcriptionBodyLimit,
    async (c) => {
      const userId = c.get('userId')
      const body = await c.req.parseBody().catch(() => {
        throw new AppError(400, 'invalid_input', 'A recording is required')
      })
      const provider = providerOf(typeof body.provider === 'string' ? body.provider : '')
      const checked = recordingChecked(body.file, provider)
      const stored = await deps.store.get(userId, provider)

      if (stored?.status !== 'ok') {
        throw new AppError(409, 'voice_key_missing', 'Save a working key for this provider first')
      }
      const audio = await recordingOf(checked.file, provider)
      const transcript = await transcribe(
        provider,
        deps.sealer.open(stored.secret),
        audio,
        deps.upstream,
        transcriptionPrompt(body.prompt),
        c.req.raw.signal,
      ).catch(markIfRefused(stored))

      return c.json(transcript)
    },
  )

  return app
}
