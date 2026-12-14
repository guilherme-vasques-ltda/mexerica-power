import assert from 'node:assert/strict'
import test from 'node:test'

import { loadAllLocalesForTest } from '../../i18n/loadAllLocalesForTest.ts'
import { brandText } from '../brand.ts'

const KEYS = [
  'Restart Nuphos, then check again.',
  'Needs {name} on this computer',
  'Mexerica AI runs through {name}, a third-party tool that is not on this computer. The button below installs it from npm (package {package}). Nothing is installed until you press it.',
  'Or pick your Claude or ChatGPT subscription above.',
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

test('the third-party name and package are passed as values, so the disabled build never renames them', () => {
  for (const key of KEYS) assert.ok(!key.includes('OpenCode'), key)
  assert.ok(KEYS.some((key) => key.includes('{name}') && key.includes('{package}')))
  assert.equal(brandText('Needs {name} on this computer', false), 'Needs {name} on this computer')
})
