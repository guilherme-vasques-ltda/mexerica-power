import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { AppError } from '@/lib/errors'
import { getNuphosUserById } from '@/lib/identity/auth'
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
  socialLinkEmail,
  socialLinkPage,
  socialLinkResultPage,
  socialLinkReturnPage,
} from '@/mexerica/social-link-page'

import type { SocialProvider } from '@/lib/identity/social'
import type { NuphosUser } from '@/lib/identity'
import type { NativeDeliveryTarget } from '@/lib/native-auth'
import type { SecondFactor } from '@/mexerica/external-mcp/pages'
import type { Context } from 'hono'

const linkCookie = { httpOnly: true, secure: true, sameSite: 'Strict', path: '/' } as const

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

  return c.html(socialLinkPage(c.req.header('Accept-Language'), 'entry'))
}

export async function confirmSocialLink(c: Context) {
  const lang = c.req.header('Accept-Language')
  const site = c.req.header('Sec-Fetch-Site')

  if (site && site !== 'same-origin') return c.html(socialLinkPage(lang, 'restart'), 403)
  const token = getCookie(c, SOCIAL_LINK_COOKIE)
  const pending = token ? await findSocialLinkConfirmation(token) : null

  if (!pending) {
    const receipt = token ? await readSocialLinkReceipt(token) : null

    if (!receipt) return c.html(socialLinkPage(lang, 'restart'), 400)
    const handoff = await findSocialLinkHandoff(receipt)

    return handoff ? redirectToNative(c, handoff, receipt.code) : c.html(socialLinkReturnPage(lang))
  }
  const delivery = pending.handle ? await findPendingNativeSession(pending.handle) : null

  if (pending.handle && !delivery) return c.html(socialLinkPage(lang, 'restart'), 400)
  const body = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>)
  const code = typeof body.code === 'string' ? body.code.trim() : ''

  try {
    const userId = await finishSocialLinkConfirmation(pending, code)

    if (pending.signedIn && pending.handle && delivery)
      return await deliverNative(c, pending.handle, userId, delivery, pending.expiresAt)
    deleteCookie(c, SOCIAL_LINK_COOKIE, linkCookie)
    const user = await getNuphosUserById(userId)

    if (!user) return c.html(socialLinkPage(lang, 'restart'), 400)

    return await finishSignIn(c, user, pending, delivery, true)
  } catch (error) {
    if (error instanceof AppError && error.code === 'otp_invalid')
      return c.html(socialLinkPage(lang, 'invalid'), 400)
    deleteCookie(c, SOCIAL_LINK_COOKIE, linkCookie)

    return c.html(
      socialLinkPage(lang, 'restart'),
      error instanceof AppError && error.status === 429 ? 429 : 400,
    )
  }
}

async function deliverNative(
  c: Context,
  handle: string,
  userId: string,
  delivery: NativeDeliveryTarget,
  confirmationExpiry?: Date,
) {
  const completed = await completeNativeSession(
    handle,
    userId,
    confirmationExpiry ? 'social-link' : undefined,
  )

  if (!completed) throw new AppError(400, 'invalid_handle', 'Start sign-in again from the app')
  if (confirmationExpiry) {
    const receipt = await makeSocialLinkReceipt(handle, completed.deliveryCode, confirmationExpiry)

    if (receipt)
      setCookie(c, SOCIAL_LINK_COOKIE, receipt.value, { ...linkCookie, maxAge: receipt.maxAge })
    else deleteCookie(c, SOCIAL_LINK_COOKIE, linkCookie)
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
  user: NuphosUser,
  attempt: { handle?: string; next?: string },
  delivery: NativeDeliveryTarget | null,
  linked = false,
) {
  if (attempt.handle && delivery) return deliverNative(c, attempt.handle, user.id, delivery)
  if (await isMfaEnabled(user.id))
    return askSecondFactor(
      c,
      { mfaToken: await createMfaChallenge(user.id), next: attempt.next, linked },
      401,
    )

  return openBrowserSession(c, user, attempt.next, linked)
}

/** Asks for the second factor, still saying which app the sign-in is for. */
export async function askSecondFactor(c: Context, step: SecondFactor, status: 400 | 401 | 429) {
  const asker = await askerBehind(step.next)

  return c.html(secondFactorPage(pageLanguage(c), { ...step, asker }), status)
}

/** Signs the browser in, once every factor the account requires has passed. */
export async function openBrowserSession(
  c: Context,
  user: NuphosUser,
  next?: string,
  linked = false,
) {
  const session = await issueSession(c, user)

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
