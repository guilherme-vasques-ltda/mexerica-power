// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { themes } from '../../../packages/design-tokens/src/tokens.mjs'
import { BRAND_NAME } from '../src/mexerica/brand.ts'

import { activeLocaleCode, t } from './main/i18n.ts'

export type AppDialogOptions = {
  title: string
  message: string
  detail?: string
  review?: {
    filesLabel: string
    files: readonly { name: string; detail?: string }[]
    prompt?: { label: string; text: string }
  }
  alternateLabel?: string
  confirmLabel?: string
  cancelLabel?: string
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"'\r]/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
      '\r': '&#13;',
    }

    return entities[character]
  })
}

/** One theme token as `light-dark()`, so the window follows the app's light or dark theme. */
function color(name: string): string {
  const [light, dark] = [themes.light[name], themes.dark[name]]

  if (typeof light !== 'string' || typeof dark !== 'string')
    throw new Error(`Dialog color needs an opaque token: ${name}`)

  return `light-dark(${light},${dark})`
}

/** Static, script-free document: resource names and errors are always text. */
export function appDialogHtml(options: AppDialogOptions): string {
  const cancel = escapeHtml(options.confirmLabel ? (options.cancelLabel ?? t('Cancel')) : t('OK'))
  const locale = activeLocaleCode()
  const review = options.review
  const items = review?.files
    .map(({ name, detail }) => {
      const description = detail ? `<p>${escapeHtml(detail)}</p>` : ''

      return `<li><p dir="auto">${escapeHtml(name)}</p>${description}</li>`
    })
    .join('')

  return `<!doctype html><html lang="${locale}" dir="${locale === 'ur' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action https://nuphos-dialog.invalid; base-uri 'none'">
<title>${escapeHtml(options.title)}</title><style>
:root { color-scheme: light dark; font: 13px -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif; color: ${color('text.primary')}; background: ${color('surface.sheet')}; }
* { box-sizing: border-box; }
body { margin: 0; height: 100vh; display: flex; flex-direction: column; border: 1px solid ${color('line.control')}; border-radius: 12px; overflow: hidden; }
header { padding: 20px 24px 8px; font-size: 12px; color: ${color('text.tertiary')}; -webkit-app-region: drag; }
main { padding: 8px 24px 24px; overflow: auto; flex: 1; overflow-wrap: anywhere; }
h1 { margin: 0 0 12px; font-size: 16px; line-height: 1.5; }
p { margin: 0; white-space: pre-wrap; line-height: 1.6; color: ${color('text.secondary')}; }
h2 { margin: 12px 0 4px; font-size: 13px; }
ul { margin: 0; padding-inline-start: 20px; }
li + li { margin-block-start: 4px; }
.message { border: 1px solid ${color('line.control')}; border-radius: 8px; padding: 8px; }
footer { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; padding: 14px 24px; border-top: 1px solid ${color('line.control')}; }
form { margin: 0; }
button { border: 1px solid ${color('line.control')}; border-radius: 10px; padding: 8px 16px; font: inherit; color: ${color('text.primary')}; background: ${color('surface.raised')}; cursor: pointer; }
button:focus-visible { outline: 2px solid ${color('line.focus')}; outline-offset: 3px; }
button:hover { filter: brightness(1.1); }
.confirm { background: ${color('action.primary')}; border-color: ${color('action.primary')}; color: ${color('text.inverse')}; }
</style></head><body><header>${BRAND_NAME} · ${escapeHtml(options.title)}</header>
<main tabindex="0"><h1>${escapeHtml(options.message)}</h1><p>${escapeHtml(options.detail ?? '')}</p>
${review?.prompt ? `<h2>${escapeHtml(review.prompt.label)}</h2><p class="message" dir="auto">${escapeHtml(review.prompt.text)}</p>` : ''}
${review ? `<h2>${escapeHtml(review.filesLabel)}</h2><ul>${items}</ul>` : ''}
</main>
<footer><form action="https://nuphos-dialog.invalid/cancel"><button autofocus>${cancel}</button></form>
${options.alternateLabel ? `<form action="https://nuphos-dialog.invalid/alternate"><button>${escapeHtml(options.alternateLabel)}</button></form>` : ''}
${options.confirmLabel ? `<form action="https://nuphos-dialog.invalid/confirm"><button class="confirm">${escapeHtml(options.confirmLabel)}</button></form>` : ''}
</footer></body></html>`
}
