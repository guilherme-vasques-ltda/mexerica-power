// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { activeLocaleCode, t } from '../../i18n.ts'

export const CREDENTIAL_ACTION = 'skyberga:credential-action'

export const credentialNames = {
  byok: 'TypeSafe · Jev',
  openrouter: 'OpenRouter',
  gemini: 'Gemini',
  openai: 'OpenAI',
  gemini_live: 'Gemini Live',
  openai_realtime: 'OpenAI Realtime',
}

export type CredentialSlot = keyof typeof credentialNames

export function credentialPage(slot: CredentialSlot, existing = false, removable = false) {
  const escape = (text: string) =>
    text.replace(
      /[&<>"']/gu,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
    )
  const personal = slot === 'gemini' || slot === 'openai' || slot === 'openrouter'
  const name = credentialNames[slot] + (personal ? ` · ${escape(t('Decisions'))}` : '')
  const live = slot === 'gemini_live' || slot === 'openai_realtime'
  const html = `<!doctype html>
<html lang="${activeLocaleCode()}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<title>${escape(t('API key'))} · ${name}</title>
<style>
:root{color-scheme:light dark}body{box-sizing:border-box;margin:0;padding:26px;font:14px system-ui;background:Canvas;color:CanvasText}
h1{font-size:22px;margin:4px 0 12px}p{line-height:1.45;margin:0 0 14px}.eyebrow{font-weight:600;font-size:12px;letter-spacing:.05em;opacity:.75}
label{display:block;font-weight:650;margin:18px 0 6px}.input,.actions{display:flex;gap:8px;align-items:center}
input{min-width:0;flex:1;padding:8px 10px;background:Field;color:FieldText;border:1px solid GrayText;border-radius:6px;font:14px ui-monospace,monospace}
button{padding:7px 11px;font:inherit;border:1px solid GrayText;border-radius:6px;cursor:pointer}
button:disabled{opacity:.5;cursor:default}button:focus-visible,input:focus-visible{outline:2px solid Highlight;outline-offset:2px}
#save:not(:disabled){background:Highlight;color:HighlightText;border-color:Highlight}#status{min-height:22px;margin:10px 0}
.actions{justify-content:flex-end;flex-wrap:wrap}#remove{margin-right:auto}
</style></head><body><main>
<div class="eyebrow">Skyberga · ${escape(t('Credentials'))}</div><h1>${name}</h1>
<p>${escape(live ? t('The test checks the key with the provider without opening a Live session.') : t('The test sends a sample question to the provider, without screen data.'))} ${escape(t('The key is stored in the macOS Keychain only when you save.'))}</p>
${existing ? `<p>${escape(t('API key'))}: <strong id="ending">••••</strong></p>` : ''}
<form id="credential" autocomplete="off">
<label for="key">${escape(existing ? t('New API key') : t('API key'))}</label>
<div class="input"><input id="key" type="password" maxlength="2048" autocomplete="off" spellcheck="false" autocapitalize="off" autofocus>
<button type="button" id="paste">${escape(t('Paste'))}</button>
<button type="button" id="show" aria-controls="key" data-show="${escape(t('Show'))}" data-hide="${escape(t('Hide'))}">${escape(t('Show'))}</button></div>
<p id="status" role="status" aria-live="polite" data-testing="${escape(t('Testing…'))}"
data-tested="${escape(t('The test passed. You can now save the key.'))}"
data-untested="${escape(t('Test this key before saving.'))}"
data-invalid="${escape(t('Check the key and try again.'))}"
data-failed="${escape(t('Could not complete the requested key operation.'))}"></p>
<div class="actions">${removable ? `<button type="button" id="remove" data-remove="${escape(t('Remove'))}" data-confirm="${escape(t('Confirm removal'))}">${escape(t('Remove'))}</button>` : ''}
<button type="button" id="cancel">${escape(t('Cancel'))}</button><button type="button" id="test" disabled>${escape(t('Test'))}</button>
<button type="button" id="save" disabled>${escape(t('Save'))}</button></div>
</form></main></body></html>`

  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`
}
