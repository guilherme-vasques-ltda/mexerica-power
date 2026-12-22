import assert from 'node:assert/strict'
import { test } from 'node:test'

import { carriesCredential } from './credential-cues.ts'

test('a step that names a credential and seems to carry it is caught', () => {
  for (const text of [
    'Usar a senha: abc123',
    'the password is hunter2',
    'token=abc',
    'Salvar a chave 4f9a_77 no arquivo',
  ])
    assert.equal(carriesCredential(text), true, text)
})

test('a step that only talks about credentials is kept', () => {
  for (const text of ['Pedir a senha ao Rui', 'Rotate the token next week', 'Ler o contrato'])
    assert.equal(carriesCredential(text), false, text)
})
