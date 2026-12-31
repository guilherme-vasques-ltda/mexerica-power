// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { getCookie } from 'hono/cookie'
import { z } from 'zod'

import { config } from '@/config'
import { redeemDeviceJoinToken } from '@/lib/agent/devices/join-tokens'
import { emailOtpDeliveryAvailable, requestEmailOtp, verifyEmailOtp } from '@/lib/email-otp'
import { AppError } from '@/lib/errors'
import { signInTime, signInWithGoogleCode } from '@/lib/identity'
import { appleEndsByHand } from '@/mexerica/apple-grants'
import { getDeletionRequest, requestAccountDeletion } from '@/lib/identity/account-deletion'
import { MAX_AVATAR_UPLOAD_BYTES, removeAvatar, uploadAvatar } from '@/lib/identity/avatar-upload'
import { setPasswordWithEmailCode, signInFromRequest } from '@/lib/identity/password'
import { FIRST_TOUCH_COOKIE, recordSignupSource } from '@/lib/identity/signup-source'
import { startSession } from '@/lib/identity/start-session'
import {
  abandonNativeSession,
  completeNativeSession,
  findNativeDeliveryTarget,
  findPendingNativeSession,
  redeemNativeSession,
  registerNativeSession,
} from '@/lib/native-auth'
import { clientIp, signInSource } from '@/lib/request-origin'
import { zv } from '@/lib/validate'
import { assertEmailNotDisposable } from '@/mexerica/disposable-email'
import { emailChange } from '@/mexerica/gestao/email-change'
import { assertLegacyGoogleSignIn } from '@/mexerica/legacy-google-sign-in'
import { ownAvatarReview } from '@/mexerica/publication-review/avatars'
import { ownTaskPreference, patchOwnProfile } from '@/mexerica/task-completion/profile'
import * as authMiddleware from '@/middleware/auth' // per request: see auth.late-binding.test.ts
import { authAIConsent } from '@/routes/auth-ai-consent'
import { authLegalConsent } from '@/routes/auth-legal-consent'
import { authMfa } from '@/routes/auth-mfa'
import { authMcpConnections } from '@/routes/auth-mcp-connections'
import { authSessions } from '@/routes/auth-sessions'

import { socialAuth } from './auth-social'

import type { NativeDeliveryTarget } from '@/lib/native-auth'
import type { AuthVariables } from '@/middleware/auth'

const requireAuth: typeof authMiddleware.requireAuth = (c, n) => authMiddleware.requireAuth(c, n)

export const auth = new Hono<{ Variables: AuthVariables }>()
auth.route('/social', socialAuth)
auth.route('/mcp-connections', authMcpConnections)
auth.route('/email-change', emailChange)
auth.route('/sessions', authSessions)
auth.route('/mfa', authMfa)
auth.route('/ai-consent', authAIConsent)
auth.route('/legal-consent', authLegalConsent)

auth.get('/me', requireAuth, async (c) => {
  const cliToken = c.get('cliToken')
  const preferences = await ownTaskPreference(c.get('userId'), c.req.query('taskCompletion'))
  const avatar = !cliToken && !c.get('agentRun') ? await ownAvatarReview(c.get('userId')) : {}

  return c.json({ ...c.get('user'), ...preferences, ...avatar, ...(cliToken ? { cliToken } : {}) })
})

auth.get('/account-deletion', requireAuth, async (c) =>
  c.json({
    ...(await getDeletionRequest(c.get('userId'))),
    // Only then does the app promise that everything goes.
    fullErasure: config.mexericaAccountErasure.mode === 'erase',
    // The app then says how to end Sign in with Apple in the Apple Account settings.
    appleEndsByHand: await appleEndsByHand(c.get('userId')),
  }),
)

auth.post('/account-deletion', requireAuth, async (c) =>
  c.json(await requestAccountDeletion(c.get('user'), await c.req.json().catch(() => null)), 202),
)

auth.patch('/me', requireAuth, async (c) => {
  const user = await patchOwnProfile(c.get('userId'), await c.req.json())
  const avatar =
    !c.get('cliToken') && !c.get('agentRun') ? await ownAvatarReview(c.get('userId')) : {}

  return c.json({ ...user, ...avatar })
})

export const avatarBodyLimit = bodyLimit({
  maxSize: MAX_AVATAR_UPLOAD_BYTES,
  onError: (c) =>
    c.json(
      {
        error: {
          code: 'avatar_too_large',
          message: 'Use an image under 2 MB',
          requestId: c.get('requestId'),
        },
      },
      413,
    ),
})

auth.put('/me/avatar', requireAuth, avatarBodyLimit, async (c) =>
  c.json(await uploadAvatar(c.get('userId'), new Uint8Array(await c.req.arrayBuffer()))),
)

auth.delete('/me/avatar', requireAuth, async (c) => c.json(await removeAvatar(c.get('userId'))))

auth.post('/password/sign-in', async (c) =>
  c.json(await startSession(c, await signInFromRequest(c))),
)

auth.post('/password/set', async (c) => {
  // Creates the account when the email is new.
  const signIn = await setPasswordWithEmailCode(await c.req.json().catch(() => null))

  await recordSignupSource(signIn.user, 'password', getCookie(c, FIRST_TOUCH_COOKIE))

  return c.json(await startSession(c, signIn))
})

// Email sign-in uses the AppError envelope. The external Google login expects its own shape.
auth.post('/email/request-code', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { email?: unknown } | null
  const email = typeof body?.email === 'string' ? body.email : ''

  assertEmailNotDisposable(email)
  await requestEmailOtp(email, clientIp(c), signInSource(c))

  return c.json({ ok: true })
})

auth.post('/email/verify-code', async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    email?: unknown
    code?: unknown
  } | null
  const email = typeof body?.email === 'string' ? body.email : ''
  const code = typeof body?.code === 'string' ? body.code.trim() : ''

  const signedInAt = signInTime()
  const user = await verifyEmailOtp(email, code)

  await recordSignupSource(user, 'email', getCookie(c, FIRST_TOUCH_COOKIE))

  return c.json(await startSession(c, { user, signedInAt }))
})

// ── Native-app sign-in (RFC 8252). These endpoints are unauthenticated by
// necessity — see lib/native-auth.ts for why that is safe. ──

auth.post('/native/session', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
  const { handle, expiresInSec } = await registerNativeSession({
    redirectUri: body?.redirectUri,
    codeChallenge: body?.codeChallenge,
    codeChallengeMethod: body?.codeChallengeMethod,
    clientState: body?.clientState,
  })

  return c.json({ handle, expiresInSec, linkConfirmation: emailOtpDeliveryAvailable() }, 201)
})

// Strictly less powerful than redeem — see findNativeDeliveryTarget for the
// invariants that keep it that way. POST, and the handle in the body rather
// than the path, so it stays out of access logs and Referer headers.
auth.post('/native/session/delivery', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
  const delivery = await findNativeDeliveryTarget(body?.handle)

  if (!delivery) {
    throw new AppError(404, 'invalid_handle', 'This sign-in request is no longer valid')
  }

  return c.json(delivery)
})

auth.post('/native/session/redeem', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
  const signIn = await redeemNativeSession(body?.handle, body?.codeVerifier, body?.code)

  return c.json(await startSession(c, signIn))
})

// `nuphos agent --join`: a one-time token from the device's owner becomes a
// credential for this device alone. No session is involved, so this stays public.
const deviceJoinSchema = z.object({
  token: z.string().min(1).max(200),
  label: z.string().trim().min(1).max(200),
  platform: z.string().trim().min(1).max(64),
  model: z.string().trim().min(1).max(64).optional(),
})

auth.post('/devices/join', zv('json', deviceJoinSchema), async (c) => {
  const { token, ...device } = c.req.valid('json')
  const joined = await redeemDeviceJoinToken(token, device)

  if (!joined)
    throw new AppError(401, 'invalid_join_token', 'This join token is invalid, used or expired')

  return c.json(joined, 201)
})

function signInFailure(
  extensions: Record<string, unknown>,
  delivery?: NativeDeliveryTarget | null,
) {
  return {
    errors: [{ message: 'Failed to sign in', extensions }],
    // Lets the landing page bounce the browser back to the app with the
    // failure, rather than leave it waiting on a listener nothing will hit.
    ...(delivery ? { nativeDelivery: delivery } : {}),
  }
}

auth.post('/google/sign-in', async (c) => {
  assertLegacyGoogleSignIn()
  const body = (await c.req.json().catch(() => null)) as {
    code?: unknown
    redirectUri?: unknown
    handle?: unknown
    firstTouch?: unknown
  } | null
  const code = typeof body?.code === 'string' ? body.code : null
  const redirectUri = typeof body?.redirectUri === 'string' ? body.redirectUri : undefined
  const handle = typeof body?.handle === 'string' && body.handle !== '' ? body.handle : undefined

  if (!code || !redirectUri) {
    return c.json(
      signInFailure({
        description: !code ? 'Missing Google authorization code' : 'Missing Google redirect URI',
      }),
      400,
    )
  }

  // Resolved up front so the success and failure paths below can both return to the app.
  let delivery: NativeDeliveryTarget | null = null

  if (handle) {
    delivery = await findPendingNativeSession(handle)
    if (!delivery) {
      return c.json(
        signInFailure({
          description: 'This sign-in request has expired — please try again from the app',
        }),
        400,
      )
    }
  }

  try {
    const signedInAt = signInTime()
    const user = await signInWithGoogleCode(code, redirectUri)

    // nuphos.ai's server makes this call, so it forwards the browser's cookie.
    await recordSignupSource(user, 'google', body?.firstTouch)

    if (handle && delivery) {
      // No session here: the app starts its own by redeeming, so neither the
      // landing page nor the browser sees a credential.
      const completed = await completeNativeSession(handle, user.id, signedInAt)

      if (!completed) {
        return c.json(
          signInFailure(
            {
              description: 'This sign-in request has expired — please try again from the app',
            },
            delivery,
          ),
          400,
        )
      }

      // `code` must reach the app only via the loopback redirect — it is what
      // proves the redeemer is the machine that just authenticated.
      return c.json({
        // The browser still never sees a credential, but the public user id is
        // needed by nuphos.ai to merge the anonymous download visitor into the
        // same PostHog person the desktop app identifies after redemption.
        data: { googleSignIn: { user: { id: user.id } } },
        nativeDelivery: { ...delivery, code: completed.deliveryCode },
      })
    }

    // Without a handle, only the nuphos.ai website's server calls this.
    return c.json({ data: { googleSignIn: await startSession(c, { user, signedInAt }, true) } })
  } catch (e) {
    if (handle) await abandonNativeSession(handle)

    return c.json(
      signInFailure(
        {
          description: e instanceof Error ? e.message : String(e),
          ...(e instanceof AppError ? { code: e.code, details: e.details } : {}),
        },
        delivery,
      ),
      e instanceof AppError && e.status === 403 ? 403 : 400,
    )
  }
})
