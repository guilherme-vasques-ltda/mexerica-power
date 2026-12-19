import assert from 'node:assert/strict'
import test from 'node:test'

import { parseLocale, setMessages, systemLocale, t } from './i18n.ts'

test('menu text is English until a language is loaded, then translated', () => {
  setMessages({})
  assert.equal(t('Quit {app}', { app: 'Nuphos' }), 'Quit Nuphos')
  setMessages({ 'Quit {app}': '結束 {app}' })
  assert.equal(t('Quit {app}', { app: 'Nuphos' }), '結束 Nuphos')
  assert.equal(t('Hide Others'), 'Hide Others')
  setMessages({})
})

test('only a supported language is accepted from a window', () => {
  assert.equal(parseLocale('zh-TW'), 'zh-TW')
  assert.equal(parseLocale('de'), 'de')
  assert.equal(parseLocale('pt-PT'), 'pt-PT')
  assert.equal(parseLocale('es-AR'), 'es-AR')
  assert.equal(parseLocale('en'), 'en')
  for (const value of ['xx-YY', 'sv', '', null, 42])
    assert.throws(() => parseLocale(value), /Invalid/u)
})

test('with nothing saved, the first supported system language wins', () => {
  assert.equal(systemLocale(['sv-SE', 'zh-Hant-TW', 'en-US']), 'zh-TW')
  assert.equal(systemLocale(['de-DE', 'zh-Hant-TW', 'en-US']), 'de')
  assert.equal(systemLocale(['pt_PT.UTF-8', 'en-US']), 'pt-PT')
  assert.equal(systemLocale(['es_AR.UTF-8', 'en-US']), 'es-AR')
  assert.equal(systemLocale(['sv-SE']), 'en')
  assert.equal(systemLocale([]), 'en')
})
