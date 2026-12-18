import assert from 'node:assert/strict'
import { test } from 'node:test'

import { LOCALES } from '../../i18n/languages.ts'

import { previewCharge, previewCopy } from './preview-copy.ts'

test('all Desktop languages describe the simulation, consent boundary, limits and known costs', () => {
  const limits = { seconds: 8, maximumCost: 37 }
  const english = previewCopy('en', limits)

  for (const { code } of LOCALES) {
    const copy = previewCopy(code, limits)

    assert.deepEqual(Object.keys(copy), Object.keys(english))
    assert.match(copy.limit, /8/)
    assert.match(copy.budget, /37/)
    assert.ok(copy.simulation.length > 0)
    assert.notEqual(copy.uncertain, copy.noPrice)
    assert.match(previewCharge(copy, { kind: 'uncertain', reserved: 37 }) ?? '', /37/)
    assert.ok(copy.explanation.length > 20)
    assert.notEqual(copy.execution, copy.guidance)
    assert.notEqual(copy.repeated, copy.risk)
    assert.notEqual(copy.noPrice, copy.unsafe)
    if (code !== 'en') assert.notEqual(copy.optIn, english.optIn)
  }
  const portuguese = previewCopy('pt-BR', limits)

  assert.equal(portuguese.optIn, 'Pedir orientação a um modelo mais forte')
  assert.match(portuguese.explanation, /Nada é coletado/)
  assert.match(portuguese.budget, /37 unidades simuladas por resposta/)
  assert.match(portuguese.budget, /não reduz a reserva da execução/)
})

test('off hides usage, missing price skips, and uncertain spend displays the held amount', () => {
  const copy = previewCopy('pt-BR', { seconds: 8, maximumCost: 8 })

  assert.equal(previewCharge(copy), undefined)
  assert.equal(previewCharge(copy, { kind: 'noPrice' }), 'Não consultado')
  assert.match(copy.noPrice, /preço não estava disponível antes da consulta/)
  assert.equal(previewCharge(copy, { kind: 'unsafe' }), 'Não consultado')
  assert.equal(
    previewCharge(copy, { kind: 'uncertain', reserved: 8 }),
    '8 unid. simuladas reservadas',
  )
  assert.equal(previewCharge(copy, { kind: 'repeated', cost: 8 }), '8 unid. simuladas')
})
