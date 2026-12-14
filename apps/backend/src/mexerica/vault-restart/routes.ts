// The routes for starting the Vault again (MEP-539), under /vault/restart for the person's own
// signed-in session, and the browser leg of a social proof under /auth/social/vault-restart. All
// of them answer 404 unless MEXERICA_VAULT_RESTART is on.
import { Hono } from 'hono'
import { setCookie } from 'hono/cookie'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { providerSettings } from '@/lib/identity/social'
import { socialAuthAttempts } from '@/lib/identity/social-store'
import { generateOpaqueToken, hashToken } from '@/lib/oauth/tokens'
import { clientIp } from '@/lib/request-origin'
import { zv } from '@/lib/validate'
import { browserLanguage } from '@/mexerica/browser-brand'
import { browserPage } from '@/mexerica/browser-page'

import { restartEnabled } from './generation'
import { mailChallengeCode } from './email-code'
import { answerChallenge, startChallenge } from './identity'
import { restartMailer, restartNotice, restartVault } from './restart'
import { acceptProvider, takeBrowserToken } from './social-proof'

import type { SocialClaims, SocialProvider } from '@/lib/identity/social'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

const id = z.string().uuid()
const x25519Key = z
  .string()
  .regex(/^[A-Za-z0-9+/]{43}=$/)
  .refine((value) => Buffer.from(value, 'base64').length === 32)
const code = z.string().trim().min(1).max(64)

/** The person, in a sign-in session of their own: never a CLI token, a Bot or a task. */
function person(c: Context<{ Variables: AuthVariables }>) {
  if (!restartEnabled()) throw new AppError(404, 'not_found', 'Not found')
  if (!c.get('sessionId') || c.get('agentRun') || c.get('cliToken'))
    throw new AppError(403, 'vault_session_required', 'Sign in on this device to do this')

  return { userId: c.get('userId'), sessionId: c.get('sessionId') }
}

export function vaultRestartRoutes() {
  return new Hono<{ Variables: AuthVariables }>()
    .get('/notice', async (c) => {
      const { userId, sessionId } = person(c)

      return c.json(await restartNotice(userId, sessionId))
    })
    .post(
      '/challenge',
      zv('json', z.object({ method: z.enum(['password', 'google', 'apple', 'oidc']) }).strict()),
      async (c) => {
        const { userId, sessionId } = person(c)

        return c.json(await startChallenge(userId, sessionId, c.req.valid('json').method), 201)
      },
    )
    .post(
      '/challenge/answer',
      zv(
        'json',
        z
          .object({
            challengeId: id,
            password: z.string().max(128).optional(),
            mfaCode: code.optional(),
            emailCode: code.optional(),
          })
          .strict(),
      ),
      async (c) => {
        const { userId, sessionId } = person(c)
        const { challengeId, ...answers } = c.req.valid('json')

        return c.json(await answerChallenge(userId, sessionId, challengeId, answers, clientIp(c)))
      },
    )
    .post(
      '/challenge/email-code',
      zv('json', z.object({ challengeId: id }).strict()),
      async (c) => {
        const { userId, sessionId } = person(c)

        return c.json(
          await mailChallengeCode(
            userId,
            sessionId,
            c.req.valid('json').challengeId,
            restartMailer(),
          ),
        )
      },
    )
    .post(
      '/',
      zv(
        'json',
        z
          .object({
            receipt: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
            device: z
              .object({ name: z.string().trim().min(1).max(64), publicKey: x25519Key })
              .strict(),
            endOtherSessions: z.boolean().default(true),
          })
          .strict(),
      ),
      async (c) => {
        const { userId, sessionId } = person(c)
        const { receipt, device, endOtherSessions } = c.req.valid('json')

        return c.json(
          await restartVault(userId, sessionId, { receipt, ...device, endOtherSessions }),
          201,
        )
      },
    )
}

const page = (heading: string, line: string) =>
  browserPage({ lang: browserLanguage, title: heading, heading, body: `<p>${line}</p>` })

/**
 * Opens the provider for the challenge's one-time link: it must sign the person in again now
 * (prompt=login where the provider takes it, and max_age=0), and its answer comes back to the
 * usual callback, which hands it to `finishVaultRestartSocial`.
 */
export function vaultRestartBrowserRoutes() {
  return new Hono().get('/begin', async (c) => {
    const { challengeId, provider } = await takeBrowserToken(c.req.query('t') ?? '')
    const settings = await providerSettings(provider)
    const state = generateOpaqueToken()
    const nonce = generateOpaqueToken()

    await socialAuthAttempts().insertOne({
      _id: hashToken(state),
      provider,
      nonce,
      vaultRestart: challengeId,
      expiresAt: new Date(Date.now() + 600_000),
    } as never)
    setCookie(c, '__Host-nuphos-oauth', state, {
      httpOnly: true,
      secure: true,
      sameSite: 'None',
      path: '/',
      maxAge: 600,
    })
    const url = new URL(settings.authorize)

    url.search = new URLSearchParams({
      client_id: settings.clientId,
      redirect_uri: settings.redirectUri,
      response_type: 'code',
      scope: provider === 'apple' ? 'name email' : 'openid email profile',
      state,
      nonce,
      ...reauthenticate(provider),
    }).toString()

    return c.redirect(url.toString())
  })
}

/** Apple takes neither; Google documents no prompt=login, so it gets its account chooser. */
export function reauthenticate(provider: SocialProvider): Record<string, string> {
  if (provider === 'apple') return { response_mode: 'form_post' }

  return { max_age: '0', prompt: provider === 'google' ? 'select_account' : 'login' }
}

/** The callback's answer for a restart's sign-in, or null when the sign-in was an ordinary one. */
export async function finishVaultRestartSocial(
  c: Context,
  provider: SocialProvider,
  claims: SocialClaims,
  attempt: object,
) {
  if (!('vaultRestart' in attempt) || typeof attempt.vaultRestart !== 'string') return null
  await acceptProvider(attempt.vaultRestart, provider, claims)

  return c.html(
    page(
      'Identidade confirmada',
      'Volte ao app para terminar de recomeçar o Cofre. Você pode fechar esta janela.',
    ),
  )
}
