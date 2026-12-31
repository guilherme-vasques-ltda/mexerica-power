// Guarani has no words in the system's date formats: the times read in Spanish, never in English.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'

const dom = new Window()

for (const [key, value] of Object.entries({ window: dom, localStorage: dom.localStorage }))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
dom.localStorage.setItem('nuphos.locale', 'gn')

const { locale } = await import('../../i18n')
const { ago, freshnessText, intlLocale } = await import('./freshnessText')

test('the relative and the full time are in Spanish', () => {
  const now = new Date('2026-12-31T12:00:00.000Z')
  const readAt = '2026-12-31T11:58:00.000Z'

  assert.equal(locale, 'gn')
  assert.equal(intlLocale, 'es')
  assert.match(ago(readAt, now), /^hace 2/u)
  assert.match(freshnessText({ state: 'complete', readAt }, now).title!, /dic/u)
})
