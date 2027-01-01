import { deleteCookie, getCookie, setCookie } from 'hono/cookie'

import { AppError } from '@/lib/errors'
import { getNuphosUserById, signInTime } from '@/lib/identity/auth'
import { isMfaEnabled } from '@/lib/identity/mfa'
import { createMfaChallenge } from '@/lib/identity/mfa-challenge'
import { issueSession } from '@/lib/identity/start-session'
import { completeNativeSession, findPendingNativeSession } from '@/lib/native-auth'
import { signInSource } from '@/lib/request-origin'
import { appLink } from '@/mexerica/app-link'
import { browserCopy, browserLanguage } from '@/mexerica/browser-brand'
import { browserPage } from '@/mexerica/browser-page'
import { askerBehind } from '@/mexerica/external-mcp/asker'
import { pageLanguage, secondFactorPage } from '@/mexerica/external-mcp/pages'
import {
  beginSocialLinkConfirmation,
  findSocialLinkConfirmation,
  finishSocialLinkConfirmation,
  SOCIAL_LINK_TTL_SECONDS,
} from '@/mexerica/social-link-confirmation'
import {
  findSocialLinkHandoff,
  makeSocialLinkReceipt,
  readSocialLinkReceipt,
} from '@/mexerica/social-link-handoff'
import {
  SOCIAL_LINK_COOKIE,
  SOCIAL_LINK_RETURN_PATH,
  socialLinkEmail,
  socialLinkPage,
  socialLinkResultPage,
  socialLinkReturnPage,
} from '@/mexerica/social-link-page'
import { webHome } from '@/mexerica/web-return'

import type { SocialProvider } from '@/lib/identity/social'
import type { SignIn } from '@/lib/identity/start-session'
import type { NativeDeliveryTarget } from '@/lib/native-auth'
import type { SecondFactor } from '@/mexerica/external-mcp/pages'
import type { NativeConfirmationFlow } from '@/mexerica/social-link-handoff'
import type { Context, Next } from 'hono'

const linkCookie = { httpOnly: true, secure: true, sameSite: 'Strict', path: '/' } as const

export async function socialBrowserHeaders(c: Context, next: Next) {
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
  c.header(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  )
  await next()
}

const isOtherSite = (c: Context) => {
  const site = c.req.header('Sec-Fetch-Site')

  return Boolean(site && site !== 'same-origin')
}

const handoffPage = (c: Context) =>
  c.html(socialLinkReturnPage(c.req.header('Accept-Language'), true, webHome(c)), 200, {
    Refresh: `0; url=${SOCIAL_LINK_RETURN_PATH}`,
  })

export async function returnNativeSocialLink(c: Context) {
  const lang = c.req.header('Accept-Language')

  if (isOtherSite(c)) return c.html(socialLinkPage(lang, 'restart', webHome(c)), 403)
  const token = getCookie(c, SOCIAL_LINK_COOKIE)
  const receipt = token ? await readSocialLinkReceipt(token) : null

  if (!receipt) return c.html(socialLinkPage(lang, 'restart', webHome(c)), 400)
  const handoff = await findSocialLinkHandoff(receipt)

  return handoff
    ? redirectToNative(c, handoff, receipt.code)
    : c.html(socialLinkReturnPage(lang, false, webHome(c)))
}

export async function beginConfirmation(
  c: Context,
  provider: SocialProvider,
  claims: Parameters<typeof beginSocialLinkConfirmation>[1],
  target: Parameters<typeof beginSocialLinkConfirmation>[2],
  userId?: string,
) {
  const token = await beginSocialLinkConfirmation(
    provider,
    claims,
    target,
    signInSource(c),
    socialLinkEmail(c.req.header('Accept-Language')),
    userId,
  )

  setCookie(c, SOCIAL_LINK_COOKIE, token, {
    ...linkCookie,
    maxAge: SOCIAL_LINK_TTL_SECONDS,
  })

  return c.html(socialLinkPage(c.req.header('Accept-Language'), 'entry', webHome(c)))
}

export async function confirmSocialLink(c: Context) {
  const lang = c.req.header('Accept-Language')

  if (isOtherSite(c)) return c.html(socialLinkPage(lang, 'restart', webHome(c)), 403)
  const token = getCookie(c, SOCIAL_LINK_COOKIE)
  const pending = token ? await findSocialLinkConfirmation(token) : null

  if (!pending)
    return token && (await readSocialLinkReceipt(token))
      ? handoffPage(c)
      : c.html(socialLinkPage(lang, 'restart', webHome(c)), 400)
  const delivery = pending.handle ? await findPendingNativeSession(pending.handle) : null

  if (pending.handle && !delivery) return c.html(socialLinkPage(lang, 'restart', webHome(c)), 400)
  const body = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>)
  const code = typeof body.code === 'string' ? body.code.trim() : ''

  try {
    const signedInAt = signInTime()
    const userId = await finishSocialLinkConfirmation(pending, code)

    if (pending.handle && delivery)
      return await deliverNative(
        c,
        pending.handle,
        { userId, signedInAt },
        delivery,
        pending.signedIn ? 'social-link' : 'sign-in',
      )
    deleteCookie(c, SOCIAL_LINK_COOKIE, linkCookie)
    const user = await getNuphosUserById(userId)

    if (!user) return c.html(socialLinkPage(lang, 'restart', webHome(c)), 400)

    return await finishSignIn(c, { user, signedInAt }, pending, delivery, true)
  } catch (error) {
    if (error instanceof AppError && error.code === 'otp_invalid')
      return c.html(socialLinkPage(lang, 'invalid', webHome(c)), 400)
    deleteCookie(c, SOCIAL_LINK_COOKIE, linkCookie)

    return c.html(
      socialLinkPage(lang, 'restart', webHome(c)),
      error instanceof AppError && error.status === 429 ? 429 : 400,
    )
  }
}

async function deliverNative(
  c: Context,
  handle: string,
  { userId, signedInAt }: { userId: string; signedInAt: Date },
  delivery: NativeDeliveryTarget,
  flow?: NativeConfirmationFlow,
) {
  const purpose = flow === 'social-link' ? flow : undefined
  const completed = await completeNativeSession(handle, userId, signedInAt, purpose)

  if (!completed) throw new AppError(400, 'invalid_handle', 'Start sign-in again from the app')
  if (flow) {
    const receipt = await makeSocialLinkReceipt(handle, completed.deliveryCode, flow)

    if (!receipt) throw new AppError(503, 'link_return_unavailable', 'Start again from the app')
    setCookie(c, SOCIAL_LINK_COOKIE, receipt.value, { ...linkCookie, maxAge: receipt.maxAge })

    return handoffPage(c)
  }

  return redirectToNative(c, delivery, completed.deliveryCode)
}

function redirectToNative(c: Context, delivery: NativeDeliveryTarget, code: string) {
  const target = new URL(delivery.redirectUri)

  target.searchParams.set('code', code)
  if (delivery.clientState) target.searchParams.set('state', delivery.clientState)

  return c.redirect(target.toString())
}

export async function finishSignIn(
  c: Context,
  signIn: SignIn,
  attempt: { handle?: string; next?: string },
  delivery: NativeDeliveryTarget | null,
  linked = false,
) {
  const { user, signedInAt } = signIn

  if (attempt.handle && delivery)
    return deliverNative(c, attempt.handle, { userId: user.id, signedInAt }, delivery)
  if (await isMfaEnabled(user.id))
    return askSecondFactor(
      c,
      {
        mfaToken: await createMfaChallenge(user.id, false, signedInAt),
        next: attempt.next,
        linked,
      },
      401,
    )

  return openBrowserSession(c, signIn, attempt.next, linked)
}

/** Asks for the second factor, still saying which app the sign-in is for. */
export async function askSecondFactor(c: Context, step: SecondFactor, status: 400 | 401 | 429) {
  const asker = await askerBehind(step.next)

  return c.html(secondFactorPage(pageLanguage(c), { ...step, asker }), status)
}

/** Signs the browser in, once every factor the account requires has passed. */
export async function openBrowserSession(
  c: Context,
  signIn: SignIn,
  next?: string,
  linked = false,
) {
  const session = await issueSession(c, signIn)

  setCookie(c, '__Host-nuphos-social', session.token, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: 30 * 24 * 60 * 60,
  })
  if (next) return c.redirect(next)
  if (linked) return c.html(socialLinkResultPage(c.req.header('Accept-Language')))

  return c.html(
    browserPage({
      lang: browserLanguage,
      title: browserCopy.social.success,
      heading: browserCopy.social.success,
      body: `<p>${browserCopy.social.return}</p><a class="btn" href="${appLink('open')}">${browserCopy.social.openApp}</a>`,
    }),
  )
}
