// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import tokens from '../../../../design/tokens.json' with { type: 'json' }
import { appLink } from '../../../backend/src/mexerica/app-link.ts'
import { tokenVars } from '../main/mexerica/skyberga/credential-page.ts'
import { activeLocaleCode, t } from '../main/i18n.ts'

type Mood = 'feliz' | 'pensativo' | 'preocupado'

const here = path.dirname(fileURLToPath(import.meta.url))
// Built app: next to dist-electron. Source and tests: the copied public folder or brand/.
const ART_ROOTS = [
  path.resolve(here, '..', 'dist', 'mexerica', 'login'),
  path.resolve(here, '..', '..', 'public', 'mexerica', 'login'),
  path.resolve(here, '..', '..', '..', '..', 'brand', 'assets', 'login'),
]
const artCache = new Map<Mood, string | null>()

/** The Mexeriquinha inline, since the tab is served by the sign-in listener alone. */
function mexeriquinha(mood: Mood): string | null {
  if (!artCache.has(mood)) {
    const file = ART_ROOTS.map((root) => path.join(root, `mexeriquinha-${mood}.png`)).find(
      (candidate) => existsSync(candidate),
    )

    artCache.set(
      mood,
      file ? `data:image/png;base64,${readFileSync(file).toString('base64')}` : null,
    )
  }

  return artCache.get(mood) ?? null
}

const STYLE = `
:root{color-scheme:light;${tokenVars(tokens.cor.claro)}}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;${tokenVars(tokens.cor.escuro)}}}
*{box-sizing:border-box}
html,body{height:100%;margin:0}
body{display:grid;place-items:center;padding:32px 24px;background:var(--surface-canvas);color:var(--text-primary);font:14px/1.5 -apple-system,BlinkMacSystemFont,'SF Pro Text',Inter,system-ui,sans-serif;-webkit-font-smoothing:antialiased;text-align:center}
main{display:flex;flex-direction:column;align-items:center;max-width:26rem}
img{width:112px;height:112px;margin-bottom:20px}
h1{margin:0 0 8px;font-size:22px;font-weight:600;letter-spacing:-.01em;text-wrap:balance}
p{max-width:22rem;margin:0;color:var(--text-secondary);text-wrap:pretty}
p+p{margin-top:6px}
a.primary{display:inline-flex;align-items:center;height:36px;margin-top:24px;padding:0 16px;border-radius:10px;background:var(--action-primary);color:var(--text-inverse);font-weight:500;text-decoration:none;transition:transform 150ms ease-out}
a.primary:hover{filter:brightness(1.08)}
a.primary:active{transform:scale(.97)}
a.primary:focus-visible{outline:2px solid var(--line-focus);outline-offset:2px}
small{margin-top:12px;font-size:12px;color:var(--text-tertiary)}
@media (prefers-reduced-motion:reduce){a.primary{transition:none}}
`

function page(mood: Mood, title: string, lines: string[]): string {
  const art = mexeriquinha(mood)

  return `<!DOCTYPE html>
<html lang="${activeLocaleCode()}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>${STYLE}</style>
</head>
<body>
  <main>
    ${art ? `<img src="${art}" alt="" />` : ''}
    <h1>${escapeHtml(title)}</h1>
    ${lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('\n    ')}
    <a class="primary" href="${appLink('open')}">${escapeHtml(t('Back to Nuphos'))}</a>
    <small>${escapeHtml(t('You can close this tab.'))}</small>
  </main>
</body>
</html>`
}

export function successHtml(): string {
  return page('feliz', t("You're logged in"), [])
}

// The browser part is done, but the account has two-factor authentication on,
// so the app asks for the code.
export function mfaHtml(): string {
  return page('pensativo', t('Almost there'), [
    t('Return to Nuphos and enter the code from your authenticator app.'),
  ])
}

// The browser part of a passkey ceremony is done; the app takes it from here.
export function passkeyDoneHtml(): string {
  return page('feliz', t('Passkey ready'), [])
}

function escapeHtml(value: string): string {
  const entities: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }

  return value.replace(/[&<>"']/g, (char) => entities[char])
}

export function errorPage(message: string): string {
  return page('preocupado', t("Couldn't sign you in"), [message])
}

/**
 * Copy for the failure codes the landing page delivers (RFC 6749 §4.1.2.1).
 * Unknown codes fall through to the code itself, which is also the legacy
 * shape: shipped builds are sent a human sentence in `error` and no
 * `error_description`.
 */
const CALLBACK_ERROR_COPY: Record<string, () => string> = {
  access_denied: () => t('Sign-in was cancelled.'),
  disposable_email_not_allowed: () =>
    t('Temporary email addresses are not accepted. Use another email address.'),
  google_signup_needs_code: () =>
    t(
      'To create a new account with Google, use a @gmail.com email. With another email, sign in with the code sent to it and connect Google in Settings.',
    ),
  account_exists: () =>
    t(
      'An account with this email already exists. Sign in with the code sent to it and connect Google in Settings.',
    ),
  invalid_request: () => t('Sign-in did not complete. Please try again.'),
  server_error: () => t('Nuphos could not complete the sign-in. Please try again.'),
  temporarily_unavailable: () => t('Nuphos took too long to answer. Please try again.'),
}

/** Anything on this machine can reach the listener, so treat both fields as untrusted text. */
export function describeCallbackFailure(params: URLSearchParams): string {
  const code = params.get('error') ?? ''
  const raw =
    params.get('error_description') ??
    (Object.hasOwn(CALLBACK_ERROR_COPY, code) ? CALLBACK_ERROR_COPY[code]() : code)

  return raw.trim().slice(0, 300) || t('Sign-in failed')
}
