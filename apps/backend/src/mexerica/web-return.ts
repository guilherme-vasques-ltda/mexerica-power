// The one address the web client's sign-in may come back to, and how a page of ours knows the
// sign-in started there, so that it offers the way back to the web and not to the app.
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'

import { config } from '@/config'

import type { Context } from 'hono'

/** Outside the paths the mobile apps claim on the web address. */
export const WEB_RETURN_PATH = '/api/web-auth/callback'

export function webReturnUri(): string | null {
  const { enabled, origin } = config.web

  return enabled && origin ? `${origin}${WEB_RETURN_PATH}` : null
}

const COOKIE = '__Host-mexerica-web-signin'
// Apple comes back with a cross-site POST, which drops Lax cookies.
const OPTIONS = { httpOnly: true, secure: true, sameSite: 'None', path: '/' } as const

/** At each start of a provider sign-in: remembers in the browser whether the web asked for it. */
export function rememberWebSignIn(c: Context, redirectUri: string | undefined) {
  if (redirectUri && redirectUri === webReturnUri())
    setCookie(c, COOKIE, '1', { ...OPTIONS, maxAge: 600 })
  else if (getCookie(c, COOKIE)) deleteCookie(c, COOKIE, OPTIONS)
}

/** The web address to go back to, for a browser whose sign-in started there. */
export function webHome(c: Context): string | undefined {
  return getCookie(c, COOKIE) && webReturnUri() ? `${config.web.origin!}/` : undefined
}
