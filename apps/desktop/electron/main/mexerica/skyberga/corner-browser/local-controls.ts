import { careOf } from '../careful-labels.ts'
import { paysNow } from '../pay-labels.ts'
import { holdsSecret, namesSecret } from '../saved/secrets.ts'
import { webDestination } from './destination.ts'
import { inspectCornerPage } from './page-state.ts'
import type { WebContents } from 'electron'

type Control =
  | { kind: 'open' | 'check'; label: string; group?: string }
  | { kind: 'fill'; label: string; value: string }

const SCOPE = String.raw`(group) => {
  if (!group) return document
  const plain = (text) => text.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLowerCase()
  const candidates = [...document.querySelectorAll('article,section,fieldset,tr,[role="row"],[role="group"]')].filter((region) => {
    if (!region.checkVisibility({opacityProperty:true, visibilityProperty:true})) return false
    const title = region.getAttribute('aria-label') ||
      region.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > legend, :scope > th')?.textContent || ''
    return plain(title) === plain(group)
  })
  return candidates.length === 1 ? candidates[0] : null
}`

const SAFE_LINK = String.raw`(scope, label) => {
  if (!scope) return null
  const plain = (text) => text.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLowerCase()
  const candidates = [...scope.querySelectorAll('a[href]')].filter((link) =>
    link.checkVisibility({opacityProperty:true, visibilityProperty:true}) &&
    !link.hasAttribute('download') &&
    !link.hasAttribute('ping') &&
    plain(link.getAttribute('aria-label') || link.textContent || '') === plain(label))
  if (candidates.length !== 1) return null
  const url = new URL(candidates[0].href)
  if (url.origin !== location.origin || url.search) return null
  return url.href
}`

const CHECK = String.raw`(scope, label) => {
  if (!scope) return false
  const plain = (text) => text.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLowerCase()
  const candidates = [...scope.querySelectorAll('input[type=radio], input[type=checkbox]')].filter((field) => {
    if (field.disabled || !field.checkVisibility({opacityProperty:true, visibilityProperty:true})) return false
    const name = field.getAttribute('aria-label') || [...(field.labels || [])].map((node) => node.textContent).join(' ')
    return plain(name) === plain(label)
  })
  if (candidates.length !== 1) return false
  const field = candidates[0]
  field.checked = true
  return field.checked === true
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
    const operation = control.kind === 'check' ? CHECK : SAFE_LINK
    const group = JSON.stringify(control.group ?? '')
    const label = JSON.stringify(control.label)
    const value: unknown = await page.executeJavaScriptInIsolatedWorld(1104, [
      { code: `(${operation})((${SCOPE})(${group}),${label})` },
    ])

    if (control.kind === 'check') return current() && value === true
    if (!current() || typeof value !== 'string') return false
    const target = webDestination(value)

    if (!target || target.origin !== webDestination(page.getURL())?.origin) return false
    await page.loadURL(target.href)

    return !page.isDestroyed() && page.getURL() === target.href
  } catch {
    return false
  }
}
