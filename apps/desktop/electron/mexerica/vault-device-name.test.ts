import assert from 'node:assert/strict'
import { test } from 'node:test'

import { vaultDeviceName } from './vault-device-name.ts'

test('a computer name that fits stays whole', () => {
  assert.equal(vaultDeviceName('MacBook-Pro.local'), 'MacBook-Pro.local (Desktop)')
  assert.equal(vaultDeviceName('m'.repeat(54)), `${'m'.repeat(54)} (Desktop)`)
  assert.equal(vaultDeviceName(''), '(Desktop)')
})

test('a longer one is cut to what the server takes and still says it is the Desktop', () => {
  assert.equal(vaultDeviceName('m'.repeat(55)), `${'m'.repeat(54)} (Desktop)`)
  assert.equal(vaultDeviceName('m'.repeat(300)).length, 64)
  assert.equal(vaultDeviceName(`${'m'.repeat(53)} de casa`), `${'m'.repeat(53)} (Desktop)`)
})

test('an accented letter or an emoji at the edge is kept whole or left out', () => {
  const accented = 'a\u0301'
  const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}'

  for (const letter of [accented, '\u{1F34A}', family]) {
    const fits = 'm'.repeat(54 - letter.length)

    assert.equal(vaultDeviceName(`${fits}${letter}xyz`), `${fits}${letter} (Desktop)`)
    assert.equal(vaultDeviceName(`${fits}m${letter}xyz`), `${fits}m (Desktop)`)
  }
})
