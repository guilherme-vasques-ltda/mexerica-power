// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { Hono } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'

import { AppError } from '@/lib/errors'
import { emailOtpDeliveryAvailable } from '@/lib/email-otp'
import { authenticateToken } from '@/lib/identity/auth'
import { FIRST_TOUCH_COOKIE, recordSignupSource } from '@/lib/identity/signup-source'
import { config } from '@/config'
import {
  SOCIAL_PROVIDERS,
  exchangeSocialCode,
  providerSettings,
  signInSocial,
} from '@/lib/identity/social'
import { socialAuthAttempts as attempts } from '@/lib/identity/social-store'
import { abandonNativeSession, findPendingNativeSession } from '@/lib/native-auth'
import { generateOpaqueToken, hashToken, safeEqualStr } from '@/lib/oauth/tokens'
import { appLink } from '@/mexerica/app-link'
import { browserCopy, browserLanguage } from '@/mexerica/browser-brand'
import { DISPOSABLE_EMAIL_CODE } from '@/mexerica/disposable-email'
import {
  captureAccountSocialLink,
  discardAccountSocialLink,
  findAccountSocialLink,
} from '@/mexerica/google-link'
import { googleLink, accountSocialLinks } from '@/mexerica/google-link-routes'
import { GOOGLE_SIGNUP_NEEDS_CODE } from '@/mexerica/google-signup'
import { beginConfirmation, confirmSocialLink, finishSignIn } from '@/mexerica/social-link-browser'
import { SOCIAL_LINK_CAPABILITY, socialLinkPage } from '@/mexerica/social-link-page'
import { deviceApproval, escapeHtml, providerName, safeNext } from '@/routes/device-approval'

import type { SocialProvider } from '@/lib/identity/social'

// Failures the person is told about in words; every other one reads as a plain failed sign-in.
const TOLD_CODES = new Set([
  DISPOSABLE_EMAIL_CODE,
  GOOGLE_SIGNUP_NEEDS_CODE,
  'account_exists',
  'google_already_linked',
  'google_email_mismatch',
  'google_in_use',
  'social_already_linked',
  'social_email_mismatch',
  'social_in_use',
])

export const socialAuth = new Hono()
socialAuth.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
  c.header(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  )
  await next()
})

socialAuth.get('/login', async (c) => {
  const handle = c.req.query('handle')

  if (handle && !(await findPendingNativeSession(handle)))
    throw new AppError(400, 'invalid_handle', 'Start sign-in again from the app')
  const suffix = handle ? `?handle=${encodeURIComponent(handle)}` : ''
  // Only configured providers are offered; with none, clients show no provider button.
  const providers = await configuredProviders()
  const links = providers.map(
    (p) =>
      `<a href="${p}/start${suffix}">${browserCopy.continueWith(escapeHtml(providerName(p)))}</a>`,
  )

  if (!links.length)
    throw new AppError(503, 'provider_unavailable', 'Social sign-in is not configured')
  // MEP-395 Lote 3: each header goes out under its Mexerica name AND the
  // legacy Nuphos name, so installed apps from before the rename keep
  // working; new clients read the Mexerica name first.
  c.header('X-Mexerica-Social-Login', '1')
  c.header('X-Nuphos-Social-Login', '1')
  // Lets apps show one button per provider and skip this page.
  c.header('X-Mexerica-Social-Providers', providers.join(','))
  c.header('X-Nuphos-Social-Providers', providers.join(','))
  if (providers.includes('oidc')) {
    c.header('X-Mexerica-Social-Oidc-Name', config.auth.oidc.name)
    c.header('X-Nuphos-Social-Oidc-Name', config.auth.oidc.name)
  }
  if (emailOtpDeliveryAvailable()) c.header(SOCIAL_LINK_CAPABILITY, '1')

  return c.html(
    `<!doctype html><html lang="${browserLanguage}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${browserCopy.social.heading}</title><style>body{font:18px system-ui;max-width:360px;margin:15vh auto;padding:24px}a{display:block;padding:16px;margin:16px 0;border:1px solid;border-radius:8px;color:inherit;text-decoration:none}</style><h1>${browserCopy.social.heading}</h1>${links.join('')}<p>${browserCopy.social.instructions}</p></html>`,
  )
})

socialAuth.route('/device', deviceApproval)
socialAuth.route('/google/link', googleLink)
socialAuth.route('/account-links', accountSocialLinks)
socialAuth.post('/confirm-link', confirmSocialLink)

socialAuth.get('/session', async (c) => {
  const token = getCookie(c, '__Host-nuphos-social')
  const identity = token ? await authenticateToken(token) : null

  if (!identity) throw new AppError(401, 'unauthorized', 'Sign in first')

  return c.json({ user: identity.user })
})

socialAuth.get('/:provider/start', async (c) => {
  const provider = parseProvider(c.req.param('provider'))
  const settings = await providerSettings(provider)
  const handle = c.req.query('handle')

  if (handle && !(await findPendingNativeSession(handle)))
    throw new AppError(400, 'invalid_handle', 'Start sign-in again from the app')
  const accountLink = Boolean(handle && (await findAccountSocialLink(handle)))
  const state = generateOpaqueToken()
  const nonce = generateOpaqueToken()

  await attempts().insertOne({
    _id: hashToken(state),
    provider,
    nonce,
    handle,
    accountLink,
    linkConfirmation:
      emailOtpDeliveryAvailable() && (!handle || c.req.query('confirm_link') === '1'),
    next: handle ? undefined : safeNext(c.req.query('next')),
    // Read here: Apple's callback is a cross-site POST, which drops Lax cookies.
    firstTouch: getCookie(c, FIRST_TOUCH_COOKIE),
    expiresAt: new Date(Date.now() + 600_000),
  })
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
    ...(provider === 'apple' ? { response_mode: 'form_post' } : {}),
    // Asked by "Use another account": skip the provider's remembered session.
    ...(c.req.query('prompt') === 'login' && provider !== 'apple'
      ? { prompt: provider === 'google' ? 'select_account' : 'login' }
      : {}),
  }).toString()

  return c.redirect(url.toString())
})

// The callback is a browser navigation, so a failure must read as a page, not as raw JSON.
// `c.error` still goes through the app's error handler first, which logs it.
socialAuth.use('/:provider/callback', async (c, next) => {
  await next()
  if (!(c.error instanceof AppError)) return
  const { status } = c.error

  c.res = c.html(
    `<!doctype html><html lang="${browserLanguage}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${browserCopy.social.failure}</title><style>body{font:18px system-ui;max-width:360px;margin:15vh auto;padding:24px}a{display:block;padding:16px;margin:16px 0;border:1px solid;border-radius:8px;color:inherit;text-decoration:none}</style><h1>${browserCopy.social.failure}</h1><p>${browserCopy.social.failureReason(c.error.code)}</p><a href="/auth/social/login">${browserCopy.social.tryAgain}</a><a href="${appLink('google-callback')}">${browserCopy.social.backToApp}</a><p>${browserCopy.social.failureInstructions}</p></html>`,
    status,
  )
})

socialAuth.on(['GET', 'POST'], '/:provider/callback', async (c) => {
  const provider = parseProvider(c.req.param('provider'))
  const input = c.req.method === 'POST' ? await c.req.parseBody() : c.req.query()
  const state = input.state
  const cookie = getCookie(c, '__Host-nuphos-oauth')

  if (typeof state !== 'string' || !cookie || !safeEqualStr(state, cookie))
    throw new AppError(400, 'invalid_state', 'Sign-in expired. Please try again.')
  const attempt = await attempts().findOneAndDelete({
    _id: hashToken(state),
    provider,
    expiresAt: { $gt: new Date() },
  })

  deleteCookie(c, '__Host-nuphos-oauth', { path: '/', secure: true })
  if (!attempt) throw new AppError(400, 'invalid_state', 'Sign-in expired. Please try again.')
  const delivery = attempt.handle ? await findPendingNativeSession(attempt.handle) : null

  if (attempt.handle && !delivery)
    throw new AppError(400, 'invalid_handle', 'Start sign-in again from the app')
  try {
    if (typeof input.code !== 'string' || !input.code || input.error)
      throw new Error('Provider sign-in was cancelled')
    const claims = await exchangeSocialCode(provider, input.code, attempt.nonce)

    if (attempt.accountLink && attempt.handle) {
      const link = await captureAccountSocialLink(provider, attempt.handle, claims)

      if (!link || !emailOtpDeliveryAvailable())
        throw new AppError(400, 'invalid_handle', 'Start again from the app')

      return await beginConfirmation(
        c,
        provider,
        claims,
        { handle: attempt.handle, signedIn: true },
        link.user.id,
      )
    }
    const identity = await signInSocial(provider, claims).catch((error: unknown) => {
      if (attempt.linkConfirmation && error instanceof AppError && error.code === 'account_exists')
        return null
      throw error
    })

    if (!identity) {
      try {
        return await beginConfirmation(c, provider, claims, {
          handle: attempt.handle,
          next: attempt.next,
          signedIn: false,
        })
      } catch (error) {
        if (error instanceof AppError && error.code === 'otp_cooldown') throw error
        throw new AppError(409, 'account_exists', 'Use your existing sign-in method')
      }
    }
    await recordSignupSource(identity.user, provider, attempt.firstTouch)

    return await finishSignIn(c, identity.user, attempt, delivery)
  } catch (error) {
    const told = error instanceof AppError && TOLD_CODES.has(error.code) ? error.code : null

    if (attempt.handle) {
      if (attempt.accountLink) await discardAccountSocialLink(attempt.handle)
      await abandonNativeSession(attempt.handle)
    }
    if (error instanceof AppError && error.code === 'otp_cooldown')
      return c.html(socialLinkPage(c.req.header('Accept-Language'), 'cooldown'), 429)
    if (delivery) {
      const target = new URL(delivery.redirectUri)

      target.searchParams.set('error', told ?? 'sign_in_failed')
      if (delivery.clientState) target.searchParams.set('state', delivery.clientState)

      return c.redirect(target.toString())
    }
    if (told) throw error
    throw new AppError(
      401,
      'sign_in_failed',
      'Sign-in failed. Use your existing account method or try again.',
    )
  }
})

async function configuredProviders(): Promise<SocialProvider[]> {
  const offered = await Promise.all(
    SOCIAL_PROVIDERS.map((provider) =>
      providerSettings(provider).then(
        () => true,
        () => false,
      ),
    ),
  )

  return SOCIAL_PROVIDERS.filter((_, index) => offered[index])
}

function parseProvider(raw: string): SocialProvider {
  const provider = SOCIAL_PROVIDERS.find((p) => p === raw)

  if (!provider) throw new AppError(404, 'unknown_provider', 'Unknown sign-in provider')

  return provider
}
