// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BRAND_NAME } from '../../src/mexerica/brand.ts'
import { t } from '../main/i18n.ts'

// Built when served, so the tab speaks the language picked in the app.
function donePage(title: string, heading: string, detail: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    html,body{margin:0;padding:0;height:100%;background:#0f0e11;color:#fff;font-family:-apple-system,BlinkMacSystemFont,system-ui,sans-serif}
    .wrap{display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:12px}
    .check{width:48px;height:48px;border-radius:50%;background:rgb(34,209,128);display:flex;align-items:center;justify-content:center;font-size:24px;color:#fff;font-weight:600}
    .title{font-size:18px;font-weight:600}
    .sub{font-size:13.5px;color:rgba(255,255,255,.6)}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="check">✓</div>
    <div class="title">${escapeHtml(heading)}</div>
    <div class="sub">${escapeHtml(detail)}</div>
  </div>
</body>
</html>`
}

export function successHtml(): string {
  return donePage(
    t("You're logged in"),
    t("You're logged in"),
    t('You can close this tab and return to Nuphos.'),
  )
}

// The browser part is done, but the account has two-factor authentication on,
// so the app asks for the code.
export function mfaHtml(): string {
  return donePage(
    t('Almost there'),
    t('Almost there'),
    t('Return to Nuphos and enter the code from your authenticator app.'),
  )
}

// The browser part of a passkey ceremony is done; the app takes it from here.
export function passkeyDoneHtml(): string {
  return donePage(t('Passkey'), t('Return to Nuphos'), t('You can close this tab.'))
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
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(t('Sign-in failed'))}</title>
  <style>
    html,body{margin:0;padding:0;height:100%;background:#0f0e11;color:#fff;font-family:-apple-system,BlinkMacSystemFont,system-ui,sans-serif}
    .wrap{display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:12px;padding:0 24px;text-align:center}
    .mark{width:48px;height:48px;border-radius:50%;background:rgb(232,72,85);display:flex;align-items:center;justify-content:center;font-size:24px;color:#fff;font-weight:600}
    .title{font-size:18px;font-weight:600}
    .sub{font-size:13.5px;color:rgba(255,255,255,.6);max-width:34rem}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="mark">!</div>
    <div class="title">${escapeHtml(t('Sign-in failed'))}</div>
    <div class="sub">${escapeHtml(message)}</div>
    <div class="sub">${escapeHtml(t('You can close this tab and try again from {brand}.', { brand: BRAND_NAME }))}</div>
  </div>
</body>
</html>`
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
