// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isWatchFrame, isWatchLine, isWatchRequest } from './watch.ts'

test('a password, one-time code or hidden control character is not watch evidence', () => {
  for (const line of [
    'Seu código de verificação é 482913',
    'G-482913 é seu código do Google',
    'A senha do wifi é girassol 22',
    'Senha: valor digitado',
    '確認コード: １２３４５６',
    '４８２９１３',
    'Twoje hasło to slonecznik',
    'Il tuo codice è arancia',
    'Kode Anda jeruk',
    'Palavra-passe: girassol',
    'Kennwort: sonnenblume',
    'Frase de recuperação: maçã rio casa',
    'セキュリティコード ひまわり',
    'complete\u200f',
  ])
    assert.equal(isWatchLine(line), false, line)
  assert.equal(isWatchLine('Lote 42 concluído'), true)
})

test('a picker command can select only an existing slot and a preset duration', () => {
  assert.equal(isWatchRequest({ type: 'watchStart', id: 1, minutes: 60 }), true)
  assert.equal(isWatchRequest({ type: 'watchResume' }), true)
  assert.equal(isWatchRequest({ type: 'watchResume', windowId: 2 }), false)
  assert.equal(isWatchRequest({ type: 'watchStart', id: -1, minutes: 60 }), false)
  assert.equal(isWatchRequest({ type: 'watchStart', id: 0, minutes: 600 }), false)
  assert.equal(isWatchRequest({ type: 'watchStart', id: 0, minutes: 60, windowId: 2 }), false)
  assert.equal(isWatchFrame({ phase: 'watching', condition: 'export complete', ai: false }), true)
  assert.equal(isWatchFrame({ phase: 'choose', condition: [], ai: true }), false)
})
