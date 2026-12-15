import assert from 'node:assert/strict'
import { test } from 'node:test'

import { LOCALES } from '../../i18n/languages.ts'

import { previewCopy } from './preview-copy.ts'

test('all Desktop languages describe the simulation, consent boundary, limits and known costs', () => {
  const english = previewCopy('en', 8, 500)

  for (const { code } of LOCALES) {
    const copy = previewCopy(code, 8, 500)

    assert.deepEqual(Object.keys(copy), Object.keys(english))
    assert.match(copy.limit, /8\D+500/)
    assert.ok(copy.explanation.length > 20)
    assert.notEqual(copy.execution, copy.guidance)
    assert.notEqual(copy.repeated, copy.risk)
    assert.notEqual(copy.noPrice, copy.unsafe)
    if (code !== 'en') assert.notEqual(copy.optIn, english.optIn)
  }
  const portuguese = previewCopy('pt-BR', 8, 500)

  assert.equal(portuguese.optIn, 'Pedir orientação a um modelo mais forte')
  assert.match(portuguese.explanation, /Nada é coletado/)
})
