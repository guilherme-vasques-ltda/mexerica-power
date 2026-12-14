// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { browserCopy, browserLanguage } from '@/mexerica/browser-brand'
import { browserPage } from '@/mexerica/browser-page'
import { DISPOSABLE_EMAIL_CODE } from '@/mexerica/disposable-email'
import { escapeHtml, isLoopbackHost } from '@/routes/oauth/shared'

import type { AuthorizeParams } from '@/routes/oauth/authorize-validate'

// Hosts of MCP clients we recognise. Anything else may still be legitimate
// (self-hosted or other clients), so it is flagged rather than refused.
const KNOWN_CLIENT_HOSTS = new Set(['claude.ai', 'claude.com', 'chatgpt.com'])

/** Where the authorization code goes, so a look-alike app name cannot hide it. */
export function redirectNotice(redirectUri: string): string {
  const { hostname, host } = new URL(redirectUri)

  if (isLoopbackHost(hostname)) return `<p class="dest">${browserCopy.oauth.returnsHere}</p>`
  const known = KNOWN_CLIENT_HOSTS.has(hostname)
  const warning = known ? '' : `<p class="warn">${browserCopy.oauth.unverified}</p>`

  return `<p class="dest">${browserCopy.oauth.returnsTo(escapeHtml(host))}</p>${warning}`
}

export function consentPage(
  params: AuthorizeParams,
  opts: { clientName: string | null; error?: string },
): string {
  const hidden = (name: string, value: string) =>
    `<input type="hidden" name="${name}" value="${escapeHtml(value)}" />`
  const appName = escapeHtml(opts.clientName || browserCopy.oauth.appFallback)
  const errorHtml = opts.error ? `<p class="error">${escapeHtml(opts.error)}</p>` : ''

  const page = browserPage({
    lang: browserLanguage,
    title: browserCopy.oauth.title,
    heading: browserCopy.oauth.heading,
    body: `<p class="sub">${browserCopy.oauth.wantsAccess(appName)}</p>${redirectNotice(params.redirectUri)}${errorHtml}<div class="scope">${browserCopy.oauth.scope(escapeHtml(params.scope))}</div><form method="post" action="/oauth/authorize">
    ${hidden('response_type', 'code')}
    ${hidden('client_id', params.clientId)}
    ${hidden('redirect_uri', params.redirectUri)}
    ${hidden('state', params.state)}
    ${hidden('scope', params.scope)}
    ${hidden('code_challenge', params.codeChallenge)}
    ${hidden('code_challenge_method', 'S256')}
    ${hidden('resource', params.resource)}
    <label for="email">${browserCopy.oauth.email}</label>
    <input id="email" name="email" type="email" autocomplete="email" required />
    <button type="button" class="secondary" id="send">${browserCopy.oauth.send}</button>
    <label for="code">${browserCopy.oauth.code}</label>
    <input id="code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" required />
    <button type="submit">${browserCopy.oauth.authorize}</button>
  </form>`,
  })

  return `${page.slice(0, -'</body></html>'.length)}<script>
    document.getElementById('send').addEventListener('click', async () => {
      const email = document.getElementById('email').value.trim()
      if (!email) return
      const btn = document.getElementById('send')
      btn.disabled = true; btn.textContent = ${JSON.stringify(browserCopy.oauth.sending)}
      try {
        const r = await fetch('/oauth/authorize/email', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        })
        const refused = !r.ok && (await r.json().catch(() => null))?.error === ${JSON.stringify(DISPOSABLE_EMAIL_CODE)}
        btn.textContent = r.ok ? ${JSON.stringify(browserCopy.oauth.sent)} : refused ? ${JSON.stringify(browserCopy.oauth.disposable)} : ${JSON.stringify(browserCopy.oauth.retry)}
      } catch { btn.textContent = ${JSON.stringify(browserCopy.oauth.retry)} }
      finally { setTimeout(() => { btn.disabled = false }, 1500) }
    })
  </script></body></html>`
}

function signInAgainUrl(params: AuthorizeParams): string {
  return `/oauth/authorize?${new URLSearchParams({
    response_type: 'code',
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    state: params.state,
    scope: params.scope,
    code_challenge: params.codeChallenge,
    code_challenge_method: 'S256',
    resource: params.resource,
    prompt: 'login',
  }).toString()}`
}

export function mfaPage(
  params: AuthorizeParams,
  opts: { clientName: string | null; mfaToken: string; error?: string },
): string {
  const hidden = (name: string, value: string) =>
    `<input type="hidden" name="${name}" value="${escapeHtml(value)}" />`
  const appName = escapeHtml(opts.clientName || browserCopy.oauth.appFallback)
  const errorHtml = opts.error ? `<p class="error">${escapeHtml(opts.error)}</p>` : ''

  return browserPage({
    lang: browserLanguage,
    title: browserCopy.oauth.title,
    heading: browserCopy.oauth.heading,
    body: `<p class="sub">${browserCopy.oauth.wantsAccess(appName)}</p>${redirectNotice(params.redirectUri)}<div class="scope">${browserCopy.oauth.scope(escapeHtml(params.scope))}</div><p>${browserCopy.oauth.mfaInstructions}</p>${errorHtml}<form method="post" action="/oauth/authorize">
    ${hidden('response_type', 'code')}
    ${hidden('client_id', params.clientId)}
    ${hidden('redirect_uri', params.redirectUri)}
    ${hidden('state', params.state)}
    ${hidden('scope', params.scope)}
    ${hidden('code_challenge', params.codeChallenge)}
    ${hidden('code_challenge_method', 'S256')}
    ${hidden('resource', params.resource)}
    ${hidden('mfa_token', opts.mfaToken)}
    <label for="mfa_code">${browserCopy.oauth.mfaCode}</label>
    <input id="mfa_code" name="mfa_code" type="text" autocomplete="one-time-code" autofocus required />
    <button type="submit">${browserCopy.oauth.authorize}</button>
  </form><a class="switch" href="${escapeHtml(signInAgainUrl(params))}">${browserCopy.oauth.signInAgain}</a>`,
  })
}

// Consent page for a browser that already has a valid Nuphos session cookie:
// no OTP, just an Authorize button. The hidden consent_token is the CSRF guard
// — see signConsentToken.
export function oneClickConsentPage(
  params: AuthorizeParams,
  opts: { clientName: string | null; email: string; consentToken: string },
): string {
  const hidden = (name: string, value: string) =>
    `<input type="hidden" name="${name}" value="${escapeHtml(value)}" />`
  const appName = escapeHtml(opts.clientName || browserCopy.oauth.appFallback)

  return browserPage({
    lang: browserLanguage,
    title: browserCopy.oauth.title,
    heading: browserCopy.oauth.heading,
    body: `<p class="sub">${browserCopy.oauth.wantsAccess(appName)}</p>${redirectNotice(params.redirectUri)}<div class="scope">${browserCopy.oauth.scope(escapeHtml(params.scope))}</div><p class="who">${browserCopy.oauth.signedInAs(escapeHtml(opts.email))}</p><form method="post" action="/oauth/authorize">
    ${hidden('response_type', 'code')}
    ${hidden('client_id', params.clientId)}
    ${hidden('redirect_uri', params.redirectUri)}
    ${hidden('state', params.state)}
    ${hidden('scope', params.scope)}
    ${hidden('code_challenge', params.codeChallenge)}
    ${hidden('code_challenge_method', 'S256')}
    ${hidden('resource', params.resource)}
    ${hidden('consent_token', opts.consentToken)}
    <button type="submit">${browserCopy.oauth.authorize}</button>
  </form><a class="switch" href="${signInAgainUrl(params)}">${browserCopy.oauth.switchAccount}</a>`,
  })
}

export function invalidConsentPage(): string {
  return browserPage({
    lang: browserLanguage,
    title: browserCopy.oauth.title,
    body: `<p>${browserCopy.oauth.requestError}</p>`,
  })
}
