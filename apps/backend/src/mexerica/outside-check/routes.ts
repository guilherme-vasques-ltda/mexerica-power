// `/mexerica-outside-check` (MEP-1744): a person turns the check of outside text on or off and saves
// the two keys it uses, in the vault their voice keys already live in.
import { randomUUID } from 'node:crypto'

import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { requireKeyOwner } from '@/mexerica/voice/key-owner'
import {
  canSeal,
  checkVoiceKey,
  VOICE_KEY_CHECKS_PER_HOUR,
  voiceKeyText,
  voiceKeyView,
} from '@/mexerica/voice/keys'

import type { MexericaOutsideCheckSettings } from '@/config/mexerica-outside-check'
import type { KeyOwnerEnv } from '@/mexerica/voice/key-owner'
import type { Upstream, VoiceKeySealer, VoiceKeyStore } from '@/mexerica/voice/keys'
import type { Context, MiddlewareHandler } from 'hono'
import type { CheckProvider } from './providers'
import type { CheckChoiceStore } from './store'

export type OutsideCheckRouteDeps = {
  settings: () => MexericaOutsideCheckSettings
  choices: CheckChoiceStore
  keys: VoiceKeyStore
  sealer: VoiceKeySealer
  upstream: Upstream
  /** An account being deleted keeps no key, even one saved while the request was made. */
  deletionPending: (userId: string) => Promise<boolean>
  removeAll: (userId: string) => Promise<void>
  now: () => Date
}

const PROVIDERS: readonly CheckProvider[] = ['google', 'openai']
const HOUR_MS = 60 * 60 * 1000
const enabledBody = z.object({ enabled: z.boolean() }).strict()

function providerOf(c: Context<KeyOwnerEnv>): CheckProvider {
  const provider = PROVIDERS.find((one) => one === c.req.param('provider'))

  if (!provider) throw new AppError(404, 'not_found', 'Unknown provider')

  return provider
}

/** `signedIn` is the server's own sign-in check, handed in where the routes are mounted. */
export function createOutsideCheckRoutes(
  deps: OutsideCheckRouteDeps,
  signedIn: MiddlewareHandler<KeyOwnerEnv>,
) {
  const app = new Hono<KeyOwnerEnv>()
  const refuseDeleted = async (userId: string) => {
    if (!(await deps.deletionPending(userId))) return
    await deps.removeAll(userId)
    throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
  }
  const check = async (userId: string, provider: CheckProvider, key: string) => {
    if (!(await deps.keys.reserve(`key-check:${userId}`, VOICE_KEY_CHECKS_PER_HOUR, HOUR_MS)))
      throw new AppError(429, 'voice_key_checks_limited', 'Too many key checks; try again later')

    return checkVoiceKey(provider, key, deps.upstream)
  }
  const view = async (userId: string) => {
    const [choice, google, openai] = await Promise.all([
      deps.choices.read(userId),
      ...PROVIDERS.map((provider) => deps.keys.get(userId, provider)),
    ])
    const saved = [google, openai].flatMap((key) => (key ? [key] : []))

    // Removed in Voice: a key saved later must not start the check again on its own.
    if (choice.enabled && !google) await deps.choices.setEnabled(userId, false)

    return {
      enabled: choice.enabled && Boolean(google),
      keys: saved.map((key) => {
        const problem = choice.problems[key.provider as CheckProvider]

        // One that happened with a key replaced since says nothing about this one.
        return {
          ...voiceKeyView(key),
          ...(problem?.revision === key.revision ? { problem: problem.kind } : {}),
        }
      }),
    }
  }

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })
  app.use('*', signedIn, requireKeyOwner)

  app.get('/capabilities', (c) => {
    const { enabled, readsPerDay } = deps.settings()

    return c.json(enabled && canSeal(deps.sealer) ? { outsideCheck: { readsPerDay } } : {})
  })
  app.use(
    '*',
    createMiddleware<KeyOwnerEnv>(async (c, next) => {
      if (!deps.settings().enabled) throw new AppError(404, 'not_found', 'Not available')
      await refuseDeleted(c.get('userId'))
      await next()
    }),
  )
  app.get('/', async (c) => c.json(await view(c.get('userId'))))
  app.put('/', async (c) => {
    const userId = c.get('userId')
    const parsed = enabledBody.safeParse(await c.req.json().catch(() => null))

    if (!parsed.success) throw new AppError(422, 'invalid_input', 'Invalid settings')
    const { enabled } = parsed.data

    if (enabled && (await deps.keys.get(userId, 'google'))?.status !== 'ok')
      throw new AppError(409, 'outside_check_needs_key', 'Save a working Gemini key first')
    await deps.choices.setEnabled(userId, enabled)

    return c.json(await view(userId))
  })
  app.put('/keys/:provider', async (c) => {
    const provider = providerOf(c)
    const userId = c.get('userId')
    const body = (await c.req.json().catch(() => null)) as { key?: unknown } | null
    const key = voiceKeyText(body?.key)
    const secret = deps.sealer.seal(key)

    if ((await check(userId, provider, key)) === 'invalid')
      throw new AppError(422, 'voice_key_invalid', 'The provider did not accept this key')
    const now = deps.now()

    await deps.keys.put({
      userId,
      provider,
      secret,
      revision: randomUUID(),
      last4: key.slice(-4),
      status: 'ok',
      checkedAt: now,
      updatedAt: now,
    })
    // The deletion request may have landed while the provider checked the key.
    await refuseDeleted(userId)

    return c.json(await view(userId))
  })
  app.post('/keys/:provider/test', async (c) => {
    const provider = providerOf(c)
    const userId = c.get('userId')
    const stored = await deps.keys.get(userId, provider)

    if (!stored) throw new AppError(404, 'voice_key_missing', 'No key saved for this provider')
    const status = await check(userId, provider, deps.sealer.open(stored.secret))

    await deps.keys.mark(userId, provider, stored.revision, status, deps.now())
    // Tried again on the next text, in case the person just added credit.
    if (status === 'ok') await deps.choices.setProblem(userId, provider, null)

    return c.json(await view(userId))
  })
  app.delete('/keys/:provider', async (c) => {
    const provider = providerOf(c)
    const userId = c.get('userId')

    await deps.keys.remove(userId, provider)
    // Without this key nothing is checked, and one saved later must not start it again on its own.
    if (provider === 'google') await deps.choices.setEnabled(userId, false)

    return c.json(await view(userId))
  })

  return app
}
