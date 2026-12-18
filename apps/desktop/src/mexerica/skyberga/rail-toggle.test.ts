// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { RAIL_LOCALES, RAIL_PT_BR, railText } from './rail-copy.ts'
import { NOTICE_PERMISSION, railNotice } from './rail-toggle.ts'

test('Accessibility missing comes first, since nothing acts without it', () => {
  assert.equal(railNotice({ accessibility: false, screen: false }, false), 'accessibility')
  assert.equal(railNotice({ accessibility: false, screen: true }, true), 'accessibility')
})

test('Screen Recording that read on before and now reads off asks to switch it off and on', () => {
  assert.equal(railNotice({ accessibility: true, screen: false }, true), 'screenStale')
  assert.equal(railNotice({ accessibility: true, screen: false }, false), 'screen')
  assert.equal(NOTICE_PERMISSION.screenStale, 'screen')
})

test('with both grants, or off macOS, there is nothing to say', () => {
  assert.equal(railNotice({ accessibility: true, screen: true }, true), null)
  assert.equal(railNotice(null, true), null)
})

test('every rail text is in all 10 locales, never empty and never the English left in', () => {
  const keys = Object.keys(RAIL_PT_BR) as (keyof typeof RAIL_PT_BR)[]

  for (const [code, table] of Object.entries(RAIL_LOCALES))
    for (const key of keys) {
      assert.ok(table[key].trim(), `${code}: ${key}`)
      assert.notEqual(table[key], key, `${code}: ${key}`)
    }
  assert.equal(railText('Skyberga: on', 'en'), 'Skyberga: on')
  assert.equal(railText('Skyberga: off', 'pt-BR'), 'Skyberga: desligado')
})
