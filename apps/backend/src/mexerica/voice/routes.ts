import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'

import { config } from '@/config'
import { decryptLinearSecret, encryptLinearSecret } from '@/lib/byos/secrets'
import { AppError } from '@/lib/errors'
import { AI_CONSENT_VERSION, readAIConsent, shownConsentVersion } from '@/lib/identity/ai-consent'
import { requireAuth } from '@/middleware/auth/core'

import { VOICE_IMPLEMENTED, voiceCapabilities } from './capabilities'
import { mongoVoiceKeyStore } from './key-store'
import { canSeal, checkVoiceKey, voiceKeyText, voiceKeyView, voiceProvider } from './keys'

import type { VoiceProvider } from './capabilities'
import type { Upstream, VoiceKeySealer, VoiceKeyStore } from './keys'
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

/** Whether the person agreed to the AI data sharing notice their client shows, or the first one. */
export type VoiceConsent = (userId: string, sent: string | undefined) => Promise<boolean>

const savedConsent: VoiceConsent = async (userId, sent) =>
  (await readAIConsent(userId, shownConsentVersion(sent) ?? AI_CONSENT_VERSION)).accepted

/** Voice sends what people say and read to AI providers, so it needs the AI sharing consent
 * on every request, even from a client that does not send the notice it shows. */
const requireVoiceConsent = (consented: VoiceConsent) =>
  createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
    if (!(await consented(c.get('userId'), c.req.header('x-nuphos-ai-consent-version')))) {
      throw new AppError(
        403,
        'ai_consent_required',
        'Confirm your AI sharing choice before using voice',
      )
    }
    await next()
  })

export type VoiceRouteDeps = {
  store: VoiceKeyStore
  /** The same sealer and key as the personal Google and Linear credentials. */
  sealer: VoiceKeySealer
  upstream: Upstream
  now: () => Date
  consented: VoiceConsent
}

/** Key checks one person may run per hour; each one is a call to the provider. */
export const VOICE_KEY_CHECKS_PER_HOUR = 30
const HOUR_MS = 60 * 60 * 1000

const defaultDeps = (): VoiceRouteDeps => ({
  store: mongoVoiceKeyStore(),
  sealer: { seal: encryptLinearSecret, open: decryptLinearSecret },
  upstream: fetch,
  now: () => new Date(),
  consented: savedConsent,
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
  const check = async (userId: string, provider: VoiceProvider, key: string) => {
    if (!(await deps.store.reserve(`key-check:${userId}`, VOICE_KEY_CHECKS_PER_HOUR, HOUR_MS))) {
      throw new AppError(429, 'voice_key_checks_limited', 'Too many key checks; try again later')
    }

    return checkVoiceKey(provider, key, deps.upstream)
  }

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })
  app.use('*', requireAuth, requireVoicePerson, requireVoiceConsent(deps.consented))

  app.get('/capabilities', (c) => {
    const voice = voiceCapabilities(
      settings,
      canSeal(deps.sealer) ? VOICE_IMPLEMENTED : { ...VOICE_IMPLEMENTED, keys: [] },
    )

    return c.json(voice ? { voice } : {})
  })

  app.get('/keys', requireEnabled, async (c) =>
    c.json({ keys: (await deps.store.list(c.get('userId'))).map(voiceKeyView) }),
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
      last4: key.slice(-4),
      status: 'ok' as const,
      checkedAt: now,
      updatedAt: now,
    }

    await deps.store.put(entry)

    return c.json({ key: voiceKeyView(entry) })
  })

  app.post('/keys/:provider/test', requireEnabled, async (c) => {
    const userId = c.get('userId')
    const provider = providerOf(c.req.param('provider'))
    const stored = await deps.store.get(userId, provider)

    if (!stored) throw new AppError(404, 'voice_key_missing', 'No key saved for this provider')
    const status = await check(userId, provider, deps.sealer.open(stored.secret))
    const checkedAt = deps.now()

    if (!(await deps.store.mark(userId, provider, stored.secret, status, checkedAt))) {
      const current = await deps.store.get(userId, provider)

      if (!current) throw new AppError(404, 'voice_key_missing', 'No key saved for this provider')

      return c.json({ key: voiceKeyView(current) })
    }

    return c.json({ key: voiceKeyView({ ...stored, status, checkedAt }) })
  })

  app.delete('/keys/:provider', requireEnabled, async (c) => {
    await deps.store.remove(c.get('userId'), providerOf(c.req.param('provider')))

    return c.body(null, 204)
  })

  return app
}
