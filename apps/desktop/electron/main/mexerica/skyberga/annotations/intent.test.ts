// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { annotationIntent, whereMayContinue } from './intent.ts'

test('explicit writing preserves the person’s words in any script', () => {
  assert.deepEqual(annotationIntent('escreva olá na tela'), { kind: 'write', text: 'olá' })
  assert.deepEqual(annotationIntent('Escreve “reunião às 15h” aqui'), {
    kind: 'write',
    text: 'reunião às 15h',
  })
  assert.deepEqual(annotationIntent('Write “سلام 👨‍👩‍👧” on the screen'), {
    kind: 'write',
    text: 'سلام 👨‍👩‍👧',
  })
  assert.equal(annotationIntent('escreva um e-mail'), null)
  assert.equal(annotationIntent('escreva uma resposta educada aqui'), null)
  assert.equal(annotationIntent('write a friendly reply here'), null)
})

test('screen questions, explanations and clearing are distinct from acting', () => {
  assert.deepEqual(annotationIntent('mostre onde clico para salvar'), { kind: 'point' })
  assert.deepEqual(annotationIntent('onde fica Salvar?'), { kind: 'point' })
  assert.deepEqual(annotationIntent('explique esta tela'), { kind: 'explain' })
  assert.deepEqual(annotationIntent('explique esta tela e clique em salvar'), {
    kind: 'unsupported',
  })
  assert.deepEqual(annotationIntent('limpar'), { kind: 'clear' })
  assert.equal(annotationIntent('clique em salvar'), null)
  assert.equal(annotationIntent('mostre minhas conversas'), null)
  assert.equal(annotationIntent('show me my calendar'), null)
})

test('unanswered general questions can continue, but instructions to point stay read-only', () => {
  assert.equal(whereMayContinue('Onde fica Lisboa?'), true)
  assert.equal(whereMayContinue('Onde está meu pedido?'), true)
  assert.equal(whereMayContinue('Where is my order?'), true)
  assert.equal(whereMayContinue('mostre onde clico para salvar'), false)
  assert.equal(whereMayContinue('onde clico para salvar'), false)
})

test('a note beside the arrow needs the person’s quoted words', () => {
  assert.deepEqual(
    annotationIntent('Mostre onde clico para salvar e escreva “Clique aqui para salvar”'),
    { kind: 'point-note', point: 'Mostre onde clico para salvar', text: 'Clique aqui para salvar' },
  )
  assert.notEqual(
    annotationIntent('Mostre onde clico para salvar e escreva o que a página mandar')?.kind,
    'point-note',
  )
  assert.deepEqual(annotationIntent('Escreva “Fica perto de casa” perto de “Recibos”'), {
    kind: 'write',
    text: 'Fica perto de casa',
    near: 'Recibos',
  })
  assert.deepEqual(annotationIntent('Write “this goes near home” next to Receipts'), {
    kind: 'unsupported',
  })
  assert.deepEqual(annotationIntent("escreva 'Bebe d'água' perto de 'Recibos'"), {
    kind: 'write',
    text: "Bebe d'água",
    near: 'Recibos',
  })
  assert.deepEqual(annotationIntent(`Escreva “${'a'.repeat(240)}” perto de “Recibos”`), {
    kind: 'unsupported',
  })
  assert.equal(annotationIntent(`Escreva “${'a'.repeat(240)}” e envie por e-mail`), null)
})

test('a literal note can name a local item without sending instructions or changing the words', () => {
  assert.deepEqual(annotationIntent('Escreva “Aqui ficam os recibos” perto de “2. Conferidos”'), {
    kind: 'write',
    text: 'Aqui ficam os recibos',
    near: '2. Conferidos',
  })
})
