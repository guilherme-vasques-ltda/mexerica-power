// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { Hono } from 'hono'
import { getCookie } from 'hono/cookie'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { authenticateToken } from '@/lib/identity/auth'
import { decideDeviceLogin, findPendingDeviceLogin } from '@/lib/identity/device-login'
import { deviceGuessQuota, redisQuota } from '@/lib/identity/device-login-quota'
import { providerSettings, SOCIAL_PROVIDERS } from '@/lib/identity/social'
import { browserCopy, browserLanguage } from '@/mexerica/browser-brand'

import type { Quota } from '@/lib/identity/device-login-quota'
import type { SocialProvider } from '@/lib/identity/social'
import type { Context } from 'hono'

/** Where `nuphos login` sends people on a server with its own OIDC provider. */
export const DEVICE_PAGE_PATH = '/auth/social/device'

const STYLE =
  'body{font:17px system-ui;max-width:400px;margin:12vh auto;padding:24px}a,button,input{display:block;box-sizing:border-box;width:100%;padding:14px;margin:12px 0;border:1px solid;border-radius:8px;font:inherit;color:inherit;background:none;text-decoration:none;text-align:center}code{font-size:20px;letter-spacing:2px}.muted{opacity:.7;font-size:15px}'

export function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (ch) => `&#${String(ch.charCodeAt(0))};`)
}

function page(body: string) {
  return `<!doctype html><html lang="${browserLanguage}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${browserCopy.device.heading}</title><style>${STYLE}</style><h1>${browserCopy.device.heading}</h1>${body}</html>`
}

export function providerName(provider: SocialProvider) {
  if (provider === 'oidc') return config.auth.oidc.name

  return provider === 'google' ? 'Google' : 'Apple'
}

async function signedInUser(c: Context) {
  const token = getCookie(c, '__Host-nuphos-social')

  return token ? ((await authenticateToken(token))?.user ?? null) : null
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
        ? `<a href="${p}/start?prompt=login&amp;next=${encodeURIComponent(next)}">${browserCopy.device.switchAccount(escapeHtml(providerName(p)))}</a>`
        : `<a href="${p}/start?next=${encodeURIComponent(next)}">${browserCopy.continueWith(escapeHtml(providerName(p)))}</a>`,
    )
    .join('')
}

/** Only a return to this page survives sign-in, so the parameter cannot redirect anywhere else. */
export function safeNext(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length > 200) return undefined
  const url = new URL(raw, 'http://local')

  if (url.origin !== 'http://local' || url.pathname !== DEVICE_PAGE_PATH) return undefined

  return url.pathname + url.search
}

// Cloudflare's Email Obfuscation would swap the address for a script this page's CSP blocks.
const showEmail = (email: string) => `<!--email_off-->${escapeHtml(email)}<!--/email_off-->`

/** Approves personal sign-ins only; agent tokens are approved through `/auth/device/approve`. */
export function createDeviceApproval(quota: Quota = redisQuota) {
  const routes = new Hono()

  routes.get('/', async (c) => {
    const code = c.req.query('code')?.trim() ?? ''
    const user = await signedInUser(c)
    const next = code ? `${DEVICE_PAGE_PATH}?code=${encodeURIComponent(code)}` : DEVICE_PAGE_PATH

    if (!user) {
      const links = await signInLinks(next)

      if (!links)
        throw new AppError(503, 'provider_unavailable', 'Social sign-in is not configured')

      return c.html(page(`<p>${browserCopy.device.signInFirst}</p>${links}`))
    }
    if (code) await deviceGuessQuota(user.id, quota)
    const pending = code ? await findPendingDeviceLogin(code) : null
    const signedInAs = `<p class="muted">${browserCopy.device.signedInAs(showEmail(user.email))}</p>`
    const switchLinks = await signInLinks(next, true)

    if (!pending) {
      const error = code ? `<p>${browserCopy.device.codeError}</p>` : ''

      return c.html(
        page(
          `${signedInAs}${error}<form method="get"><input name="code" placeholder="ABCD-EFGH" autocomplete="off" autofocus required><button>${browserCopy.continue}</button></form>${switchLinks}`,
        ),
      )
    }
    const from = pending.requesterIp ? escapeHtml(pending.requesterIp) : ''
    const client = escapeHtml(browserCopy.device.clientName(pending.clientName))

    return c.html(
      page(
        `<p>${browserCopy.device.request(client, from, showEmail(user.email))}</p><p>${browserCopy.device.code} <code>${escapeHtml(code.toUpperCase())}</code></p><p class="muted">${browserCopy.device.instructions}</p><form method="post"><input type="hidden" name="code" value="${escapeHtml(code)}"><button name="decision" value="approve">${browserCopy.device.approve}</button><button name="decision" value="deny">${browserCopy.device.deny}</button></form>${switchLinks}`,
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
    const user = await signedInUser(c)

    if (!user) throw new AppError(401, 'unauthorized', 'Sign in first')
    await deviceGuessQuota(user.id, quota)
    const form = await c.req.parseBody()
    const deny = form.decision === 'deny'

    await decideDeviceLogin(form.code, user, { decision: deny ? 'deny' : 'personal' })

    return c.html(
      page(deny ? `<p>${browserCopy.device.denied}</p>` : `<p>${browserCopy.device.approved}</p>`),
    )
  })

  return routes
}

export const deviceApproval = createDeviceApproval()
