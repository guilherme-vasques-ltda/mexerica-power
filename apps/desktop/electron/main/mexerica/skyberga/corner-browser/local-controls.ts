import { careOf } from '../careful-labels.ts'
import { paysNow } from '../pay-labels.ts'
import { holdsSecret, namesSecret } from '../saved/secrets.ts'
import { webDestination } from './destination.ts'
import { inspectCornerPage } from './page-state.ts'
import type { WebContents } from 'electron'

type Control = { kind: 'open'; label: string } | { kind: 'fill'; label: string; value: string }
const SAFE_LINK = String.raw`(label) => {
  const plain = (text) => text.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLowerCase()
  const candidates = [...document.querySelectorAll('a[href]')].filter((link) =>
    link.checkVisibility({opacityProperty:true, visibilityProperty:true}) &&
    !link.hasAttribute('download') &&
    !link.hasAttribute('ping') &&
    plain(link.getAttribute('aria-label') || link.textContent || '') === plain(label))
  if (candidates.length !== 1) return null
  const url = new URL(candidates[0].href)
  if (url.origin !== location.origin || url.search) return null
  return url.href
}`

const FILL = String.raw`(label, value) => {
  const plain = (text) => text.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLowerCase()
  const candidates = [...document.querySelectorAll('input, textarea')].filter((field) => {
    if (!field.checkVisibility({opacityProperty:true, visibilityProperty:true})) return false
    if (field.disabled || field.readOnly || field.autocomplete || field.autocapitalize === 'none') return false
    if (field.tagName === 'INPUT' && !['text','search','number','date','email','tel','url'].includes(field.type))
      return false
    const fieldLabel = field.getAttribute('aria-label') || [...(field.labels || [])].map((node) => node.textContent).join(' ')
    return plain(fieldLabel) === plain(label)
  })
  if (candidates.length !== 1) return false
  const field = candidates[0]
  field.value = value
  return field.value === value
}`

export async function localControl(page: WebContents, control: Control, current: () => boolean) {
  const words = control.label.normalize('NFKC').toLowerCase()
  const effect = careOf(words)

  if (effect.sends || effect.deletes || effect.pays || effect.trashes || paysNow(words, true))
    return false
  if (namesSecret(control.label) || (control.kind === 'fill' && holdsSecret(control.value)))
    return false
  if ((await inspectCornerPage(page, current, false)).kind !== 'ready' || !current()) return false
  try {
    if (control.kind === 'fill') {
      const result: unknown = await page.executeJavaScriptInIsolatedWorld(1104, [
        { code: `(${FILL})(${JSON.stringify(control.label)},${JSON.stringify(control.value)})` },
      ])

      return current() && result === true
    }
    const value: unknown = await page.executeJavaScriptInIsolatedWorld(1104, [
      { code: `(${SAFE_LINK})(${JSON.stringify(control.label)})` },
    ])

    if (!current() || typeof value !== 'string') return false
    const target = webDestination(value)

    if (!target || target.origin !== webDestination(page.getURL())?.origin) return false
    await page.loadURL(target.href)

    return !page.isDestroyed() && page.getURL() === target.href
  } catch {
    return false
  }
}
