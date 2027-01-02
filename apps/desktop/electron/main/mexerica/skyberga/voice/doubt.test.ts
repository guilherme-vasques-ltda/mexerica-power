// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { actsInDoubt, beganAlone, maybeSaidNo } from './doubt.ts'

test('only the voice right before the request puts it in doubt', () => {
  assert.equal(beganAlone([2], 'Ei Berga fecha a aba', 'fecha a aba'), true)
  assert.equal(beganAlone([0, 3], 'Ei Berga fecha a aba', 'fecha a aba'), false)
  assert.equal(beganAlone([0], 'fecha a aba', 'fecha a aba'), true)
  assert.equal(beganAlone([1], 'Skyberga', ''), true)
  assert.equal(beganAlone([], 'fecha a aba', 'fecha a aba'), false)
})

test('a written no and a stop act at once', () => {
  for (const text of [
    'Não apaga',
    'nunca apaga isso',
    'don’t send it',
    'no lo envíes',
    'не отправляй',
    'Pare',
    'pausa',
    'cancela',
    'stop',
  ])
    assert.equal(actsInDoubt(text), true, text)
  for (const text of [
    'apaga a pasta',
    'nota nova',
    'notas de hoje',
    'Música apaga',
    'negócio fechado',
    'continua',
    'sim pode enviar',
    'none of it',
  ])
    assert.equal(actsInDoubt(text), false, text)
})

test('a no among the other readings puts the request in doubt, unless it is written', () => {
  assert.equal(maybeSaidNo(['Apaga as fotos', 'Não apaga as fotos'], 'Apaga as fotos'), true)
  assert.equal(maybeSaidNo(['Don’t send it'], 'Send it'), true)
  assert.equal(maybeSaidNo(['Não apaga a foto'], 'Não apaga as fotos'), false)
  assert.equal(maybeSaidNo(['Abre no Safari'], 'Abre o Safari'), false)
  assert.equal(maybeSaidNo([], 'Apaga as fotos'), false)
})
