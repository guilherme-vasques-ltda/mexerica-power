// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { getCookie } from 'hono/cookie'

import { authenticateFromCookies } from '@/lib/cookie-auth'
import { requestEmailOtp, verifyEmailOtp } from '@/lib/email-otp'
import { AppError } from '@/lib/errors'
import { signInTime } from '@/lib/identity/auth'
import { isMfaEnabled } from '@/lib/identity/mfa'
import { createMfaChallenge, verifyMfaChallenge } from '@/lib/identity/mfa-challenge'
import { FIRST_TOUCH_COOKIE, recordSignupSource } from '@/lib/identity/signup-source'
import { isRecentlyVerified, markVerified } from '@/lib/identity/step-up'
import { issueAuthCode } from '@/lib/oauth/store'
import { signConsentToken, verifyConsentToken } from '@/lib/oauth/tokens'
import { clientIp, signInSource } from '@/lib/request-origin'
import { browserCopy } from '@/mexerica/browser-brand'
import { DISPOSABLE_EMAIL_CODE, isMexericaDisposableEmail } from '@/mexerica/disposable-email'
import { redirectBackWithError, validateAuthorize } from '@/routes/oauth/authorize-validate'
import {
  consentPage,
  invalidConsentPage,
  mfaPage,
  oneClickConsentPage,
} from '@/routes/oauth/consent-pages'
import { CONSENT_TOKEN_TTL_SEC, consentPageHeaders } from '@/routes/oauth/shared'

import type { NuphosUser } from '@/lib/identity/types'
import type { AuthorizeValidation } from '@/routes/oauth/authorize-validate'
import type { Context, Hono } from 'hono'

/** Bounces a refused request back to its app when its redirect was verified. */
function refuseAuthorize(
  c: Context,
  refusal: Extract<AuthorizeValidation, { ok: false }>,
  redirectUri: string | undefined,
  state: string | undefined,
) {
  if (refusal.safe && redirectUri) {
    return c.redirect(
      redirectBackWithError(redirectUri, state ?? '', refusal.error, refusal.description),
    )
  }

  return c.html(invalidConsentPage(), 400)
}

export function registerOauthAuthorizeRoutes(oauthRoutes: Hono) {
  // GET /oauth/authorize — render consent + login.
  oauthRoutes.get('/authorize', async (c) => {
    const q = c.req.query()
    const validation = await validateAuthorize({
      responseType: q.response_type ?? '',
      clientId: q.client_id ?? '',
      redirectUri: q.redirect_uri ?? '',
      state: q.state ?? '',
      scope: q.scope ?? '',
      codeChallenge: q.code_challenge ?? '',
      codeChallengeMethod: q.code_challenge_method ?? '',
      resource: q.resource ?? '',
    })

    consentPageHeaders(c, validation.ok ? validation.params.redirectUri : undefined)
    if (!validation.ok) return refuseAuthorize(c, validation, q.redirect_uri, q.state)

    // A browser that already carries a valid Nuphos session skips the OTP and
    // gets a one-click Authorize button. `prompt=login` forces the login form.
    if (c.req.query('prompt') !== 'login') {
      const cookieUser = (await authenticateFromCookies(c.req.header('Cookie')))?.user

      if (cookieUser) {
        return c.html(
          oneClickConsentPage(validation.params, {
            clientName: validation.clientName,
            email: cookieUser.email,
            consentToken: signConsentToken({
              userId: cookieUser.id,
              clientId: validation.params.clientId,
              ttlSec: CONSENT_TOKEN_TTL_SEC,
            }),
          }),
        )
      }
    }

    return c.html(consentPage(validation.params, { clientName: validation.clientName }))
  })

  // POST /oauth/authorize/email — send the OTP to the entered address.
  oauthRoutes.post('/authorize/email', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { email?: unknown } | null
    const email = typeof body?.email === 'string' ? body.email : ''

    if (!email) return c.json({ error: 'invalid_request' }, 400)
    if (isMexericaDisposableEmail(email)) return c.json({ error: DISPOSABLE_EMAIL_CODE }, 400)
    try {
      await requestEmailOtp(email, clientIp(c), signInSource(c))
    } catch {
      // Don't leak whether the address exists / is configured; the page shows a
      // generic result either way.
    }

    return c.json({ ok: true })
  })

  // POST /oauth/authorize — verify OTP, mint the code, redirect back.
  oauthRoutes.post('/authorize', async (c) => {
    const approvedAt = new Date()
    const form = await c.req.parseBody()
    const get = (k: string) => (typeof form[k] === 'string' ? (form[k] as string) : '')

    const validation = await validateAuthorize({
      responseType: get('response_type'),
      clientId: get('client_id'),
      redirectUri: get('redirect_uri'),
      state: get('state'),
      scope: get('scope'),
      codeChallenge: get('code_challenge'),
      codeChallengeMethod: get('code_challenge_method'),
      resource: get('resource'),
    })

    consentPageHeaders(c, validation.ok ? validation.params.redirectUri : undefined)
    if (!validation.ok) return refuseAuthorize(c, validation, get('redirect_uri'), get('state'))

    let userId: string
    const consentToken = get('consent_token')

    if (consentToken) {
      // Cookie-session consent: re-authenticate the cookie and check the CSRF
      // token binds to this user + client and hasn't expired.
      const signedInAt = signInTime()
      const identity = await authenticateFromCookies(c.req.header('Cookie'))

      if (
        !identity ||
        !verifyConsentToken(consentToken, identity.user.id, validation.params.clientId)
      ) {
        return c.html(
          consentPage(validation.params, {
            clientName: validation.clientName,
            error: browserCopy.oauth.sessionError,
          }),
          400,
        )
      }
      // A grant outlives the session, so it needs a recent check as a new token does.
      if (!(await isRecentlyVerified(identity.user.id, identity.sessionId))) {
        return c.html(
          mfaPage(validation.params, {
            clientName: validation.clientName,
            mfaToken: await createMfaChallenge(identity.user.id, false, signedInAt),
          }),
        )
      }
      userId = identity.user.id
    } else if (get('mfa_token')) {
      // The second step of an email sign-in, as POST /auth/mfa/verify is for the app,
      // or of a one-click consent from a session not verified recently.
      const mfaToken = get('mfa_token')

      try {
        userId = (await verifyMfaChallenge(mfaToken, get('mfa_code'))).userId
        const identity = await authenticateFromCookies(c.req.header('Cookie'))

        // One code covers the next consents from this browser too.
        if (identity?.sessionId && identity.user.id === userId)
          await markVerified(identity.sessionId)
      } catch (err) {
        if (!(err instanceof AppError)) throw err

        return c.html(
          mfaPage(validation.params, {
            clientName: validation.clientName,
            mfaToken,
            error: browserCopy.oauth.mfaError(err.code),
          }),
          400,
        )
      }
    } else {
      const email = get('email')
      const code = get('code')
      const signedInAt = signInTime()
      let user: NuphosUser

      try {
        user = await verifyEmailOtp(email, code)
        // A first-time email gets its account here.
        await recordSignupSource(user, 'oauth', getCookie(c, FIRST_TOUCH_COOKIE))
      } catch {
        return c.html(
          consentPage(validation.params, {
            clientName: validation.clientName,
            error: browserCopy.oauth.codeError,
          }),
          400,
        )
      }
      // As in startSession: with two-factor authentication on, the email code
      // earns only a challenge, and the grant waits for the second factor.
      if (await isMfaEnabled(user.id)) {
        return c.html(
          mfaPage(validation.params, {
            clientName: validation.clientName,
            mfaToken: await createMfaChallenge(user.id, false, signedInAt),
          }),
        )
      }
      userId = user.id
    }

    const authCode = await issueAuthCode({
      approvedAt,
      clientId: validation.params.clientId,
      userId,
      redirectUri: validation.params.redirectUri,
      codeChallenge: validation.params.codeChallenge,
      scope: validation.params.scope,
      resource: validation.params.resource,
    })

    const url = new URL(validation.params.redirectUri)

    url.searchParams.set('code', authCode)
    if (validation.params.state) url.searchParams.set('state', validation.params.state)

    return c.redirect(url.toString())
  })
}
