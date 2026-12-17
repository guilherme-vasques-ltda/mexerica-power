import assert from 'node:assert/strict'
import test from 'node:test'

import { loadAllLocalesForTest } from '../../i18n/loadAllLocalesForTest.ts'
import { brandText } from '../brand.ts'

const KEYS = [
  'Restart Nuphos, then check again.',
  'Mexerica AI needs no key: it uses your account.',
  'This server is not offering Mexerica Engine for this computer. Ask your server administrator to check that it is enabled and supports your system.',
  'Your Bot needs an AI to think with before it can be created.',
]
const LOCALES = Object.entries(loadAllLocalesForTest())

test('the connection and blocker texts reach the screen as Mexerica in English and every language', () => {
  for (const key of KEYS) assert.ok(!brandText(key).includes('Nuphos'), key)
  for (const [code, messages] of LOCALES)
    for (const key of KEYS) {
      assert.ok(messages[key], `${code} translates ${key}`)
      assert.ok(!brandText(messages[key]).includes('Nuphos'), `${code}: ${key}`)
    }
  assert.equal(
    brandText('Restart Nuphos, then check again.'),
    'Restart Mexerica, then check again.',
  )
})

test('the connection and blocker texts never suggest OpenCode or a separate install', () => {
  for (const key of KEYS) {
    assert.doesNotMatch(key, /OpenCode|\{package\}/)
    for (const [, messages] of LOCALES) assert.doesNotMatch(messages[key], /OpenCode|\{package\}/)
  }
})
