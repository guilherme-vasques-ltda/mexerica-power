// The setup page of a login's one-time code (MEP-804): static HTML with no script of its own.
// Its preload (setup-preload.ts) reads the form and sends it to main; the page's own world gets
// no API. No network, no navigation, no stored history; the link field is a password input that
// is never revealed or copied.
import { t } from '../../main/i18n.ts'

import { SETUP_PAGE_PREFIX } from './setup.ts'

const escape = (text: string) =>
  text.replace(
    /[&<>"']/gu,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  )

/** The messages the preload shows for each fixed code main answers with. */
export function setupMessages(): Record<string, string> {
  return {
    invalid_uri: t('This setup link is not valid.'),
    invalid_origin: t('Check the sites: 1 to 10 https addresses, without paths.'),
    revision_changed: t('This login changed. Close this window and open the login again.'),
    not_a_login: t('One-time codes can be set up for logins only.'),
    unavailable: t('Codes cannot be kept on this computer now.'),
    denied: t('This window can no longer save. Close it and try again.'),
  }
}

export function setupPage(title: string, origins: readonly string[]): string {
  const data = Object.entries(setupMessages())
    .map(([code, text]) => ` data-${code.replaceAll('_', '-')}="${escape(text)}"`)
    .join('')
  const html = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<title>${escape(t('Set up one-time codes'))}</title><style>
body{margin:0;padding:20px;font:13px system-ui,sans-serif;background:#fff;color:#1d1d1f}
@media (prefers-color-scheme:dark){body{background:#1f1f1f;color:#eee}}
h1{font-size:15px;margin:0 0 4px}p,li{margin:6px 0;line-height:1.4}ul{padding-left:18px}.muted{opacity:.7}
label{display:block;margin-top:14px;font-weight:600}input,textarea{box-sizing:border-box;width:100%;
margin-top:6px;padding:7px;font:13px ui-monospace,monospace;border:1px solid #999;border-radius:6px;
background:transparent;color:inherit}textarea{height:84px;resize:none}#error{color:#c62828;min-height:18px}
.actions{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}button{padding:6px 14px;font:inherit}
</style></head><body><form id="setup" autocomplete="off">
<h1>${escape(t('Set up one-time codes'))}</h1><p class="muted">${escape(title)}</p>
<ul id="notice"><li>${escape(t('Your authenticator app is still needed: keep using it to get each code.'))}</li>
<li>${escape(t('The setup key is saved only on this computer, with no backup in the cloud. The app does not sync it or send it to Bots, but any program or terminal running under your account on this computer can read the credentials saved on it.'))}</li>
<li>${escape(t('In this version, neither the Vault nor Bots generate or enter the code.'))}</li></ul>
<label for="uri">${escape(t('Setup link (otpauth://)'))}</label>
<input id="uri" type="password" autocomplete="off" spellcheck="false" required>
<p class="muted">${escape(t('Paste the otpauth:// link your service shows as text or behind its QR code. The app you copy it from may keep it in its history.'))}</p>
<label for="sites">${escape(t('Sites where you sign in with this code'))}</label>
<textarea id="sites" spellcheck="false" required>${escape(origins.join('\n'))}</textarea>
<p class="muted">${escape(t('One https address per line, exactly as the sign-in page shows it, such as https://login.example.com'))}</p>
<p id="error" role="alert"${data}></p>
<div class="actions"><button type="button" id="cancel">${escape(t('Cancel'))}</button>
<button type="submit">${escape(t('Save'))}</button></div></form></body></html>`

  return `${SETUP_PAGE_PREFIX}${encodeURIComponent(html)}`
}
