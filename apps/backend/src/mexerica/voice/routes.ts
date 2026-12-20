import { randomUUID } from 'node:crypto'

import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'

import { config } from '@/config'
import { bergaActsAllowed } from '@/config/mexerica-voice'
import { decryptLinearSecret, encryptLinearSecret } from '@/lib/byos/secrets'
import { AppError } from '@/lib/errors'
import { meterVoiceUse } from '@/mexerica/metering/sources'
import { requireAuth } from '@/middleware/auth/core'

import { accountVoicesFor } from './account-voices'
import { audioToolRoutes } from './audio-tools/routes'
import { mongoAudioToolsStore } from './audio-tools/store'
import { mongoBotVoiceStore } from './bot-voice-store'
import { botVoiceRoutes, ownedBot } from './bot-voice-routes'
import { VOICE_IMPLEMENTED, voiceCapabilities } from './capabilities'
import { requireVoiceConsent, savedConsent } from './consent'
import { mongoVoiceCostDeps, overCapGuard } from './cost/cap'
import { voiceCostRoutes } from './cost/routes'
import { requireKeyOwner } from './key-owner'
import { accountDeletionPending, deleteAllVoiceKeys, mongoVoiceKeyStore } from './key-store'
import { canSeal, checkVoiceKey, voiceKeyText, voiceKeyView, voiceProvider } from './keys'
import { mountMuseTerms, mountMuseTermsRevocation, mongoMuseTermsStore } from './muse-terms'
import { openProviderSocket } from './provider-socket'
import { mountRealtimeRoutes } from './realtime-routes'
import { mountBergaDrive } from './relay/berga-drive'
import { mountSpeechRoute } from './speech-route'
import { mongoSpeechChoiceStore, speechVoiceRoutes } from './speech-voices'
import { mountTranscriptionRoute } from './transcription-route'

export { VOICE_SPEECH_PER_HOUR } from './speech-route'

import type { AudioToolsStore } from './audio-tools/store'
import type { BotVoiceDeps } from './bot-voice-routes'
import type { BergaDriveOptions } from './relay/berga-drive'
import type { VoiceProvider } from './capabilities'
import type { VoiceConsent } from './consent'
import type { VoiceCostDeps } from './cost/cap'
import type { StoredVoiceKey, Upstream, VoiceKeySealer, VoiceKeyStore } from './keys'
import type { SpeechChoiceStore } from './speech-voices'
import type { DictationDeps } from './transcription-route'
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

/** The voice routes as they are mounted, each with the signed-in person. */
export type VoiceApp = Hono<{ Variables: AuthVariables }>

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
  /** Each person's audio tools for their Bots; offered only while Bots can keep files. */
  audioTools: AudioToolsStore
  botStorage: () => boolean
  /** The cost screen's reads and the monthly cap; without it no cap is applied. */
  cost?: VoiceCostDeps
  /** Keeps a read-aloud or a dictation in the usage record, counts only. */
  meterVoice?: typeof meterVoiceUse
} & Omit<BotVoiceDeps, 'store'> &
  BergaDriveOptions &
  DictationDeps

/** Key checks one person may run per hour; each one is a call to the provider. */
export const VOICE_KEY_CHECKS_PER_HOUR = 30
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
  bots: mongoBotVoiceStore(),
  ownedBot,
  audioTools: mongoAudioToolsStore(),
  botStorage: () => config.mexericaBotStorage.enabled,
  cost: mongoVoiceCostDeps(),
  meterVoice: meterVoiceUse,
})

export function createMexericaVoiceRoutes(
  settings: MexericaVoiceSettings = config.mexericaVoice,
  deps: VoiceRouteDeps = defaultDeps(),
) {
  const app: VoiceApp = new Hono<{ Variables: AuthVariables }>()
  const museTerms = deps.museTerms ?? mongoMuseTermsStore()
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
  mountMuseTermsRevocation(app, museTerms, requireAuth, requireVoicePerson)
  app.use('*', requireAuth, requireVoicePerson, requireVoiceConsent(deps.consented))
  const refuseWhileDeleting = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
    if (await deps.deletionPending(c.get('userId'))) await refuseDeleted(c.get('userId'))
    await next()
  })

  for (const path of [
    '/keys/*',
    '/speech',
    '/realtime/*',
    '/speech/*',
    '/transcription',
    '/dictation/*',
    '/bots',
    '/bots/*',
    '/relay/berga-drive',
    '/audio-tools/*',
  ])
    app.use(path, refuseWhileDeleting)

  // Once the month's estimate reaches the cap the person set, a new spend on their key is refused;
  // a call already running goes on. Bots' audio tools and file transcription are not stopped here.
  const costOn = () => settings.enabled && settings.cost === true

  for (const path of ['/speech', '/transcription', '/relay/calls', '/realtime/*'])
    app.use(path, overCapGuard(costOn, deps.cost, deps.now))

  const offered = () => ({ ...settings, audioTools: settings.audioTools && deps.botStorage() })
  const offer = () =>
    voiceCapabilities(
      offered(),
      canSeal(deps.sealer) ? deps.implemented : { ...deps.implemented, keys: [] },
      deps.now(),
    )

  // Acting by voice is offered to the people it is on for, in the team they ask about, and nobody else.
  const actsHere = (c: {
    req: { query: (name: string) => string | undefined }
    get: (key: 'userId') => string
  }) => bergaActsAllowed(settings, c.req.query('teamId'), c.get('userId'))

  app.get('/capabilities', (c) => {
    const voice = offer()

    if (voice?.relay?.bergaActs && !actsHere(c)) {
      const { bergaActs: _off, ...relay } = voice.relay

      return c.json({ voice: { ...voice, relay } })
    }

    return c.json(voice ? { voice } : {})
  })
  const account = accountVoicesFor(deps)

  if (deps.cost)
    app.route(
      '/cost',
      voiceCostRoutes(costOn, { ...deps.cost, ownedBot: deps.ownedBot, now: deps.now }),
    )

  app.route('/bots', botVoiceRoutes(offer, { ...deps, account }))
  mountBergaDrive(app, (c) => offer()?.relay?.bergaActs === 1 && actsHere(c), deps)
  app.route(
    '/audio-tools',
    audioToolRoutes(offer, { choices: deps.audioTools, ownedBot: deps.ownedBot }),
  )
  app.route(
    '/speech/voices',
    speechVoiceRoutes(() => offer()?.speechVoices ?? [], providerOf, deps.choices, account),
  )

  app.put('/keys/:provider', requireEnabled, async (c) => {
    const userId = c.get('userId')
    const provider = providerOf(c.req.param('provider'))

    // A key only a provider that reads aloud takes is asked for only while it reads.
    if (!voiceCapabilities(offered(), deps.implemented, deps.now())?.keys.includes(provider))
      throw new AppError(404, 'not_found', 'Unknown voice provider')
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

    if (provider === 'meta' && !offer()?.keys.includes(provider))
      throw new AppError(404, 'not_found', 'Unknown voice provider')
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

  mountSpeechRoute(app, settings, deps, { offer, providerOf, account, markIfRefused })
  mountRealtimeRoutes(app, settings, deps)
  mountMuseTerms(
    app,
    requireEnabled,
    () => offer()?.dictation?.providers.includes('meta') === true,
    museTerms,
  )
  mountTranscriptionRoute(app, settings, deps, {
    offer,
    museTerms,
    guard: requireEnabled,
    reserve: (userId) =>
      deps.store.reserve(`transcription:${userId}`, VOICE_TRANSCRIPTIONS_PER_HOUR, HOUR_MS),
    markIfRefused,
  })

  return app
}
