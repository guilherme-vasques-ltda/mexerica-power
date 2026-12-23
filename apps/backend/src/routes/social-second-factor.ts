import { AppError } from '@/lib/errors'
import { getNuphosUserById } from '@/lib/identity/auth'
import { verifyMfaChallenge } from '@/lib/identity/mfa-challenge'
import { messagePage, pageLanguage, secondFactorPage } from '@/mexerica/external-mcp/pages'
import { openBrowserSession } from '@/mexerica/social-link-browser'
import { safeNext } from '@/routes/device-approval'

import type { Context } from 'hono'

/** Finishes a browser sign-in with Google or Apple on an account with two-factor authentication. */
export async function confirmSecondFactor(c: Context) {
  const lang = pageLanguage(c)
  const site = c.req.header('Sec-Fetch-Site')

  if (site && site !== 'same-origin') return c.html(messagePage(lang, 'invalid'), 403)
  const form = await c.req.parseBody()
  const mfaToken = typeof form.mfa_token === 'string' ? form.mfa_token : ''
  const next = safeNext(form.next)
  let userId: string

  try {
    userId = (await verifyMfaChallenge(mfaToken, form.mfa_code)).userId
  } catch (error) {
    if (!(error instanceof AppError)) throw error
    const locked = error.status === 429

    return c.html(
      secondFactorPage(lang, { mfaToken, next, error: locked ? 'tooMany' : 'mfaError' }),
      locked ? 429 : 400,
    )
  }
  const user = await getNuphosUserById(userId)

  return user ? openBrowserSession(c, user, next) : c.html(messagePage(lang, 'invalid'), 400)
}
