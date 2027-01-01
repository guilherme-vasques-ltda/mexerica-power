import assert from 'node:assert/strict'
import test from 'node:test'

import { numberCommand } from './words.ts'

const choose = (number: number) => ({ kind: 'choose', number })

test('asks for the numbers with none on screen', () => {
  for (const text of [
    'mostre os números',
    'Mostrar números.',
    'show numbers',
    'muestra los números',
  ])
    assert.deepEqual(numberCommand(text, false), { kind: 'show' }, text)
})

test('takes nothing else until they are on screen, as a button may be named 7', () => {
  for (const text of ['clique no 7', '7', 'próximos', 'esconda os números'])
    assert.equal(numberCommand(text, false), null, text)
})

test('chooses by digit or word', () => {
  for (const text of [
    'clique no 7',
    'Clique no sete.',
    'aperte o 7',
    'clica no número sete',
    '7',
    'sete',
    'click 7',
  ])
    assert.deepEqual(numberCommand(text, true), choose(7), text)
  assert.deepEqual(numberCommand('clique no quarenta e dois', true), choose(42))
  assert.deepEqual(numberCommand('vinte', true), choose(20))
})

test('leaves names and longer requests alone', () => {
  for (const text of ['clique em Salvar', 'clique no 7 e envie', 'mande 7 reais', 'próxima página'])
    assert.equal(numberCommand(text, true), null, text)
})

test('pages and leaves', () => {
  assert.deepEqual(numberCommand('próximos', true), { kind: 'next' })
  assert.deepEqual(numberCommand('anteriores', true), { kind: 'previous' })
  assert.deepEqual(numberCommand('esconda os números', true), { kind: 'hide' })
})
