import assert from 'node:assert/strict'
import { test } from 'node:test'

import { passwordStrength, strongEnough } from './strength.ts'

test('a password under twelve characters is never enough', () => {
  assert.equal(passwordStrength('Ab1!Ab1!Ab1'), 0)
  assert.equal(strongEnough('Ab1!Ab1!Ab1'), false)
})

test('a long phrase is enough, and a longer varied one is strong', () => {
  assert.equal(strongEnough('café na varanda às sete'), true)
  assert.equal(passwordStrength('Café na varanda às 7 horas!'), 4)
})

test('a repeated or common pattern stays weak, however long', () => {
  assert.equal(strongEnough('aaaaaaaaaaaaaaaaaaaa'), false)
  assert.equal(strongEnough('minhasenha1234567'), false)
})
