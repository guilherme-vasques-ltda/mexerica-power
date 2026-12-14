import assert from 'node:assert/strict'
import test from 'node:test'

import { loadAllLocalesForTest } from '../../i18n/loadAllLocalesForTest.ts'
import { brandText } from '../brand.ts'

const KEYS = [
  'Restart Nuphos, then check again.',
  'Needs OpenCode on this computer',
  'Mexerica AI runs through OpenCode, which is not on this computer.',
  'Install OpenCode here, or pick your Claude or ChatGPT subscription above.',
  'Your Bot needs an AI to think with before it can be created.',
]
const LOCALES = Object.entries(loadAllLocalesForTest())

test('the install and blocker texts reach the screen as Mexerica in English and every language', () => {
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

test('without the Engine the OpenCode word is shown as the product Engine, with it as OpenCode', () => {
  assert.equal(
    brandText('Needs OpenCode on this computer', false),
    'Needs Mexerica Engine on this computer',
  )
  assert.equal(
    brandText('Needs OpenCode on this computer', true),
    'Needs OpenCode on this computer',
  )
})
