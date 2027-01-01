// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { Hono } from 'hono'
import { getCookie } from 'hono/cookie'

import { AppError } from '@/lib/errors'
import { authenticateSession, signInTime } from '@/lib/identity/auth'
import { decideDeviceLogin, findPendingDeviceLogin } from '@/lib/identity/device-login'
import { deviceGuessQuota, redisQuota } from '@/lib/identity/device-login-quota'
import { verifySecondFactor } from '@/lib/identity/mfa'
import { isRecentlyVerified, markVerified } from '@/lib/identity/step-up'
import { providerName, providerSettings, SOCIAL_PROVIDERS } from '@/lib/identity/social'
import { browserCopy, browserLanguage } from '@/mexerica/browser-brand'
import { browserPage, providerButton } from '@/mexerica/browser-page'
import { CONSENT_PATH, MANAGE_PATH } from '@/mexerica/external-mcp/contract'

import type { Quota } from '@/lib/identity/device-login-quota'
import type { SocialProvider } from '@/lib/identity/social'
import type { Context } from 'hono'

/** Where `nuphos login` sends people on a server with its own OIDC provider. */
export const DEVICE_PAGE_PATH = '/auth/social/device'

export function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (ch) => `&#${String(ch.charCodeAt(0))};`)
}

function page(body: string) {
  return browserPage({
    lang: browserLanguage,
    title: browserCopy.device.heading,
    heading: browserCopy.device.heading,
    body,
  })
}

export { providerName }

async function signedIn(c: Context) {
  const token = getCookie(c, '__Host-nuphos-social')

  return token ? await authenticateSession(token) : null
}

async function signInLinks(next: string, switching = false) {
  const offered = await Promise.all(
    SOCIAL_PROVIDERS.map((p) =>
      providerSettings(p).then(
        () => p,
        () => null,
      ),
    ),
  )

  return offered
    .filter((p): p is SocialProvider => p !== null)
    .map((p) =>
      switching
        ? providerButton(
            p,
            `${p}/start?prompt=login&amp;next=${encodeURIComponent(next)}`,
            browserCopy.device.switchAccount(escapeHtml(providerName(p))),
          )
        : providerButton(
            p,
            `${p}/start?next=${encodeURIComponent(next)}`,
            browserCopy.continueWith(escapeHtml(providerName(p))),
          ),
    )
    .join('')
}

const RETURN_PATHS = new Set([DEVICE_PAGE_PATH, CONSENT_PATH, MANAGE_PATH])

/** Only a return to these pages survives sign-in, so the parameter cannot redirect anywhere else. */
export function safeNext(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length > 200 || !URL.canParse(raw, 'http://local'))
    return undefined
  const url = new URL(raw, 'http://local')

  if (url.origin !== 'http://local' || !RETURN_PATHS.has(url.pathname)) return undefined

  return url.pathname + url.search
}

// Cloudflare's Email Obfuscation would swap the address for a script this page's CSP blocks.
const showEmail = (email: string) => `<!--email_off-->${escapeHtml(email)}<!--/email_off-->`

/** Asks for the second factor in place, so approving goes on from the same terminal code. */
function secondFactorPage(code: string, error?: string) {
  const problem = error ? `<p class="error">${error}</p>` : ''

  return page(
    `${problem}<p>${browserCopy.device.mfaInstructions}</p><form method="post"><input type="hidden" name="code" value="${escapeHtml(code)}"><input name="mfa_code" aria-label="${browserCopy.oauth.mfaCode}" autocomplete="one-time-code" autofocus required><button name="decision" value="approve">${browserCopy.device.approve}</button><button class="secondary deny" name="decision" value="deny" formnovalidate>${browserCopy.device.deny}</button></form>`,
  )
}

/** Approves personal sign-ins only; agent tokens are approved through `/auth/device/approve`. */
export function createDeviceApproval(quota: Quota = redisQuota) {
  const routes = new Hono()

  routes.get('/', async (c) => {
    const code = c.req.query('code')?.trim() ?? ''
    const user = (await signedIn(c))?.user
    const next = code ? `${DEVICE_PAGE_PATH}?code=${encodeURIComponent(code)}` : DEVICE_PAGE_PATH

    if (!user) {
      const links = await signInLinks(next)

      if (!links)
        throw new AppError(503, 'provider_unavailable', 'Social sign-in is not configured')

      return c.html(
        page(`<p>${browserCopy.device.signInFirst}</p><div class="links">${links}</div>`),
      )
    }
    if (code) await deviceGuessQuota(user.id, quota)
    const pending = code ? await findPendingDeviceLogin(code) : null
    const signedInAs = `<p class="muted">${browserCopy.device.signedInAs(showEmail(user.email))}</p>`
    const switchLinks = await signInLinks(next, true)

    if (!pending) {
      const error = code ? `<p>${browserCopy.device.codeError}</p>` : ''

      return c.html(
        page(
          `${signedInAs}${error}<form method="get"><input name="code" placeholder="ABCD-EFGH" autocomplete="off" autofocus required><button>${browserCopy.continue}</button></form><div class="links">${switchLinks}</div>`,
        ),
      )
    }
    const from = pending.requesterIp ? escapeHtml(pending.requesterIp) : ''
    const client = escapeHtml(browserCopy.device.clientName(pending.clientName))

    return c.html(
      page(
        `<p>${browserCopy.device.request(client, from, showEmail(user.email))}</p><p>${browserCopy.device.code} <code>${escapeHtml(code.toUpperCase())}</code></p><p class="muted">${browserCopy.device.instructions}</p><form method="post"><input type="hidden" name="code" value="${escapeHtml(code)}"><button name="decision" value="approve">${browserCopy.device.approve}</button><button class="secondary deny" name="decision" value="deny">${browserCopy.device.deny}</button></form><div class="links">${switchLinks}</div>`,
      ),
    )
  })

  routes.post('/', async (c) => {
    // The session cookie is SameSite=Lax, so a cross-site form never carries it; Sec-Fetch-Site
    // also refuses a same-site page on another host. Not Origin: under this route's
    // `Referrer-Policy: no-referrer` browsers send `Origin: null` even from this page.
    const site = c.req.header('sec-fetch-site')

    if (site && site !== 'same-origin')
      throw new AppError(403, 'forbidden', 'Approve from this page only')
    const signedInAt = signInTime()
    const identity = await signedIn(c)

    if (!identity) throw new AppError(401, 'unauthorized', 'Sign in first')
    const { user, sessionId } = identity

    await deviceGuessQuota(user.id, quota)
    const form = await c.req.parseBody()
    const deny = form.decision === 'deny'

    if (!deny && !(await isRecentlyVerified(user.id, sessionId))) {
      const code = typeof form.code === 'string' ? form.code : ''

      if (!form.mfa_code) return c.html(secondFactorPage(code))
      try {
        await verifySecondFactor(user.id, form.mfa_code)
      } catch (error) {
        if (!(error instanceof AppError)) throw error
        const locked = error.status === 429

        return c.html(
          secondFactorPage(
            code,
            locked ? browserCopy.device.mfaLocked : browserCopy.oauth.mfaError(error.code),
          ),
          locked ? 429 : 400,
        )
      }
      if (sessionId) await markVerified(sessionId)
    }

    await decideDeviceLogin(form.code, user, { decision: deny ? 'deny' : 'personal' }, signedInAt)

    return c.html(
      page(deny ? `<p>${browserCopy.device.denied}</p>` : `<p>${browserCopy.device.approved}</p>`),
    )
  })

  return routes
}

export const deviceApproval = createDeviceApproval()
