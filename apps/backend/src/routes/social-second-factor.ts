import { AppError } from '@/lib/errors'
import { getNuphosUserById } from '@/lib/identity/auth'
import { verifyMfaChallenge } from '@/lib/identity/mfa-challenge'
import { messagePage, pageLanguage } from '@/mexerica/external-mcp/pages'
import { askSecondFactor, openBrowserSession } from '@/mexerica/social-link-browser'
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
  const linked = form.linked === '1'
  let verified: Awaited<ReturnType<typeof verifyMfaChallenge>>

  try {
    verified = await verifyMfaChallenge(mfaToken, form.mfa_code)
  } catch (error) {
    if (!(error instanceof AppError)) throw error
    const locked = error.status === 429

    return askSecondFactor(
      c,
      { mfaToken, next, linked, error: locked ? 'tooMany' : 'mfaError' },
      locked ? 429 : 400,
    )
  }
  const user = await getNuphosUserById(verified.userId)

  return user
    ? openBrowserSession(c, { user, signedInAt: verified.signedInAt }, next, linked)
    : c.html(messagePage(lang, 'invalid'), 400)
}
