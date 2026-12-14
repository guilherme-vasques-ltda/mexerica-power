import assert from 'node:assert/strict'
import { test } from 'node:test'

import { LOCALES } from '../../../../src/i18n/languages.ts'

import { vpsMessage } from './vps-copy.ts'

test('Linux agent guidance follows the terminal locale and preserves the exact vault item', (t) => {
  const original = process.env

  process.env = { ...original, LC_ALL: '', LC_MESSAGES: '' }
  t.after(() => {
    process.env = original
  })
  const variants = new Set<string>()

  for (const { code } of LOCALES) {
    process.env.LANG = code.replace('-', '_') + '.UTF-8'
    const vault = vpsMessage('vault')

    assert.match(vault, /Secret Service/u)
    assert.match(vault, /mexerica-engine/u)
    assert.match(vpsMessage('package'), /Linux/u)
    variants.add(vault)
  }
  assert.equal(variants.size, LOCALES.length)
  process.env.LC_MESSAGES = 'pt_BR.UTF-8@default'
  assert.match(vpsMessage('vault'), /Desbloqueie/u)
  process.env.LC_ALL = 'C'
  assert.match(vpsMessage('package'), /Check the Linux agent/u)
})
