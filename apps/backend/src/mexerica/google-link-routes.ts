import { Hono } from 'hono'

import { config } from '@/config'
import { emailOtpDeliveryAvailable } from '@/lib/email-otp'
import { AppError } from '@/lib/errors'
import { SOCIAL_ID_FIELDS, SOCIAL_PROVIDERS, providerSettings } from '@/lib/identity/social'
import { requireRecentVerification } from '@/lib/identity/step-up'
import {
  completeGoogleLink,
  completeAccountSocialLink,
  googleLinkStatus,
  startAccountSocialLink,
  startGoogleLink,
  unlinkAccountSocialLink,
  unlinkGoogle,
} from '@/mexerica/google-link'
import { linkableUser } from '@/mexerica/social-link-identity'
import { requireAuth } from '@/middleware/auth'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

/** Connect or disconnect Google on the signed-in account, mounted at /auth/social/google/link. */
export const googleLink = new Hono<{ Variables: AuthVariables }>()
export const accountSocialLinks = new Hono<{ Variables: AuthVariables }>()

/** Only a recent sign-in session may change how the account signs in, never an agent run. */
async function recentSession(c: Context<{ Variables: AuthVariables }>) {
  const sessionId = c.get('sessionId')

  if (!sessionId) throw new AppError(403, 'session_required', 'Sign in to manage this account')
  await requireRecentVerification(c.get('userId'), sessionId, true)

  return sessionId
}

googleLink.get('/', requireAuth, async (c) => c.json(await googleLinkStatus(c.get('userId'))))

googleLink.post('/start', requireAuth, async (c) => {
  const body = (await c.req.json().catch(() => null)) as { handle?: unknown } | null

  return c.json(await startGoogleLink(c.get('userId'), await recentSession(c), body?.handle))
})

googleLink.post('/complete', requireAuth, async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null

  return c.json(await completeGoogleLink(c.get('userId'), await recentSession(c), body ?? {}))
})

googleLink.delete('/', requireAuth, async (c) =>
  c.json(await unlinkGoogle(c.get('userId'), await recentSession(c))),
)

function supportedProvider(raw: string) {
  if (!emailOtpDeliveryAvailable())
    throw new AppError(503, 'email_not_configured', 'Email confirmation is unavailable')

  return knownProvider(raw)
}

function knownProvider(raw: string) {
  const provider = SOCIAL_PROVIDERS.find((item) => item === raw)

  if (!provider) throw new AppError(404, 'unknown_provider', 'Unknown sign-in provider')

  return provider
}

accountSocialLinks.get('/', requireAuth, async (c) => {
  if (!emailOtpDeliveryAvailable()) return c.json({ providers: [], unlink: true })
  const user = await linkableUser(c.get('userId'))
  const providers = await Promise.all(
    SOCIAL_PROVIDERS.map(async (provider) => {
      try {
        await providerSettings(provider)
      } catch {
        return null
      }

      return {
        provider,
        name:
          provider === 'oidc' ? config.auth.oidc.name : provider === 'google' ? 'Google' : 'Apple',
        linked: Boolean(user[SOCIAL_ID_FIELDS[provider]]),
      }
    }),
  )

  // `unlink` tells newer apps that DELETE /:provider exists; older apps ignore it.
  return c.json({ providers: providers.filter((provider) => provider !== null), unlink: true })
})

accountSocialLinks.post('/:provider/start', requireAuth, async (c) => {
  const provider = supportedProvider(c.req.param('provider'))
  const body = (await c.req.json().catch(() => null)) as { handle?: unknown } | null

  return c.json(
    await startAccountSocialLink(provider, c.get('userId'), await recentSession(c), body?.handle),
  )
})

accountSocialLinks.post('/:provider/complete', requireAuth, async (c) => {
  const provider = supportedProvider(c.req.param('provider'))
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null

  return c.json(
    await completeAccountSocialLink(provider, c.get('userId'), await recentSession(c), body ?? {}),
  )
})

accountSocialLinks.delete('/:provider', requireAuth, async (c) => {
  const provider = knownProvider(c.req.param('provider'))

  return c.json(await unlinkAccountSocialLink(provider, c.get('userId'), await recentSession(c)))
})
