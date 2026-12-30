import assert from 'node:assert/strict'
import { test } from 'node:test'
import { estatistica } from './comparar.mjs'
import { medicaoSegura } from './diagnostico.mjs'

test('reports the median and slowest response without reordering the samples', () => {
  const amostra = [19, 8, 11]

  assert.deepEqual(estatistica(amostra), { n: 3, mediana: 11, pior: 19 })
  assert.deepEqual(amostra, [19, 8, 11])
})

test('only actual measurements count, and an empty sample has no timing', () => {
  assert.deepEqual(estatistica([20, 0, null, undefined, NaN]), { n: 2, mediana: 10, pior: 20 })
  assert.deepEqual(estatistica([]), { n: 0, mediana: null, pior: null })
})

test('a diagnostic reports the reply shape without returning window IDs, tokens or contents', () => {
  assert.deepEqual(
    medicaoSegura({
      dados: { window_id: 42, elements: [{ element_token: 'fixture:1', value: 'demo' }] },
      texto: 'demo refused by focus',
      erro: true,
    }),
    { motivo: 'focus', rows: 1, tokens: 1, janela: true },
  )
})
