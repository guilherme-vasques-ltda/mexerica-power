// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import tokens from '../../../../../../design/tokens.json' with { type: 'json' }
import { activeLocaleCode, t } from '../../i18n.ts'

import type { Theme } from '../../../../../../packages/design-tokens/src/tokens.mjs'

export const CREDENTIAL_ACTION = 'skyberga:credential-action'

export const credentialSlots = [
  'byok',
  'openrouter',
  'gemini',
  'openai',
  'gemini_live',
  'openai_realtime',
] as const

export type CredentialSlot = (typeof credentialSlots)[number]

/** The name the person reads for each key: the provider, never an internal part. */
export function credentialTitle(slot: CredentialSlot) {
  if (slot === 'byok') return t('Key for quick decisions')
  if (slot === 'openrouter') return t('OpenRouter key')
  if (slot === 'gemini' || slot === 'gemini_live') return t('Google key')

  return t('OpenAI key')
}

/** A design-token theme as CSS custom properties, for pages built in the main process. */
export const tokenVars = (theme: Theme) =>
  Object.entries(theme)
    .map(([name, value]) => {
      if (typeof value === 'string') return `--${name.replace('.', '-')}:${value}`
      const hex = value.color.slice(1)
      const rgb = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(',')

      return `--${name.replace('.', '-')}:rgba(${rgb},${value.alpha})`
    })
    .join(';')

const ICON =
  'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"'
const PASTE_ICON = `<svg ${ICON}><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg>`
const EYE_ICON = `<svg ${ICON}><path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/></svg>`

const STYLE = `
:root{color-scheme:light;${tokenVars(tokens.cor.claro)}}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;${tokenVars(tokens.cor.escuro)}}}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;background:var(--surface-sheet);color:var(--text-primary);font:13px/1.45 -apple-system,BlinkMacSystemFont,'SF Pro Text',Inter,system-ui,sans-serif;letter-spacing:-.005em;-webkit-font-smoothing:antialiased}
main{display:flex;flex-direction:column;min-height:100%;padding:20px 20px 16px}
form{display:flex;flex-direction:column;flex:1}
h1{margin:0;font-size:15px;font-weight:600}
.lede{margin:4px 0 16px;font-size:12.5px;color:var(--text-secondary)}
.saved{margin:0 0 12px;font-size:12px;color:var(--text-tertiary)}
.saved strong{font:500 12px 'SF Mono',Menlo,Monaco,monospace;color:var(--text-primary)}
.reuse{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 16px;padding:12px;border-radius:12px;background:var(--surface-sunken)}
.reuse p{margin:0;font-size:12.5px;color:var(--text-secondary)}
label{display:block;margin:0 0 6px;font-size:12px;font-weight:500;color:var(--text-secondary)}
.field{display:flex;align-items:center;gap:2px;height:36px;padding:0 4px 0 10px;border:1px solid var(--line-control);border-radius:6px;background:var(--surface-sunken)}
.field:focus-within{outline:2px solid var(--line-focus);outline-offset:1px}
input{flex:1;min-width:0;height:100%;padding:0;border:0;outline:0;background:transparent;color:var(--text-primary);font:13px 'SF Mono',Menlo,Monaco,monospace}
input::placeholder{color:var(--text-tertiary);font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text',Inter,system-ui,sans-serif}
.icon{display:grid;place-items:center;width:28px;height:28px;padding:0;border:0;border-radius:8px;background:transparent;color:var(--text-tertiary);cursor:pointer;transition:background-color 150ms ease-out,color 150ms ease-out}
.icon:hover:not(:disabled){background:var(--state-hover);color:var(--text-primary)}
.icon[aria-pressed=true]{color:var(--text-primary)}
.icon svg{width:14px;height:14px}
#status{min-height:18px;margin:8px 0 0;font-size:12px;color:var(--text-tertiary)}
#status[data-tone=danger]{color:var(--status-danger)}
.actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-top:auto;padding-top:16px}
.btn{height:32px;padding:0 12px;border:1px solid transparent;border-radius:10px;font:500 13px/1 inherit;cursor:pointer;transition:background-color 150ms ease-out,color 150ms ease-out,transform 150ms ease-out}
.btn:active:not(:disabled){transform:scale(.97)}
.btn:disabled,.icon:disabled{cursor:not-allowed}
.ghost{background:transparent;color:var(--text-secondary)}
.ghost:hover:not(:disabled){background:var(--state-hover);color:var(--text-primary)}
.secondary{flex-shrink:0;border-color:var(--line-control);background:var(--surface-sheet);color:var(--text-primary)}
.secondary:hover:not(:disabled){background:var(--surface-hover)}
.primary{background:var(--action-primary);color:var(--text-inverse)}
.primary:disabled{background:var(--surface-sunken);color:var(--text-tertiary)}
#remove{margin-right:auto;color:var(--status-danger)}
.btn:focus-visible,.icon:focus-visible{outline:2px solid var(--line-focus);outline-offset:2px}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
`

export function credentialPage(
  slot: CredentialSlot,
  existing = false,
  removable = false,
  reusable = false,
) {
  const escape = (text: string) =>
    text.replace(
      /[&<>"']/gu,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
    )
  const title = escape(credentialTitle(slot))
  const reuse = reusable
    ? `<div class="reuse"><p>${escape(t('You already saved this key in {place}.', { place: t('Connect your AI') }))}</p>
<button type="button" class="btn secondary" id="reuse">${escape(t('Use the saved key'))}</button></div>`
    : ''
  const html = `<!doctype html>
<html lang="${activeLocaleCode()}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<title>${title}</title>
<style>${STYLE}</style></head><body><main>
<h1>${title}</h1>
<p class="lede">${escape(t('Paste your key. It is kept only in the Keychain on this Mac.'))}</p>
${existing ? `<p class="saved">${escape(t('Saved key'))}: <strong id="ending">••••</strong></p>` : ''}
${reuse}
<form id="credential" autocomplete="off">
<label for="key">${escape(existing ? t('New API key') : t('API key'))}</label>
<div class="field"><input id="key" type="password" maxlength="2048" autocomplete="off" spellcheck="false" autocapitalize="off" autofocus>
<button type="button" class="icon" id="paste" aria-label="${escape(t('Paste'))}">${PASTE_ICON}</button>
<button type="button" class="icon" id="show" aria-controls="key" aria-pressed="false" aria-label="${escape(t('Show'))}" data-show="${escape(t('Show'))}" data-hide="${escape(t('Hide'))}">${EYE_ICON}</button></div>
<p id="status" role="status" aria-live="polite" data-testing="${escape(t('Checking the key…'))}"
data-invalid="${escape(t('This key did not work. Check it and try again.'))}"
data-failed="${escape(t('Could not save the key. Try again.'))}"
data-reuse-failed="${escape(t('The saved key did not work here. Paste another key.'))}"></p>
<div class="actions">${removable ? `<button type="button" class="btn ghost" id="remove" data-remove="${escape(t('Remove'))}" data-confirm="${escape(t('Confirm removal'))}">${escape(t('Remove'))}</button>` : ''}
<button type="button" class="btn ghost" id="cancel">${escape(t('Cancel'))}</button>
<button type="submit" class="btn primary" id="save" disabled>${escape(t('Save'))}</button></div>
</form></main></body></html>`

  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`
}
