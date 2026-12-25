// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { findWhere, parseWhere } from './where.ts'

import type { OcrLabel } from './label-match.ts'

const labels = (...texts: string[]): OcrLabel[] =>
  texts.map((text, y) => ({ text, windowId: 1, rect: { x: 0, y: y * 20, width: 80, height: 16 } }))
const found = (text: string, ...texts: string[]) => {
  const asked = parseWhere(text)

  return asked && findWhere(labels(...texts), asked)?.map((label) => label.text)
}

test('asking where something is names the words to look for', () => {
  for (const text of [
    'onde está Salvar?',
    'Onde fica o botão Salvar',
    'cadê o salvar?',
    'mostra onde está "Salvar"',
    'onde eu clico para salvar?',
    'aponta para Salvar',
    'where is the Salvar button?',
    "Where's Salvar",
  ])
    assert.deepEqual(parseWhere(text), { query: 'salvar', circle: false, whole: false }, text)
  assert.deepEqual(parseWhere('circula o Salvar'), { query: 'salvar', circle: true, whole: false })
  assert.deepEqual(parseWhere('circle Save'), { query: 'save', circle: true, whole: false })
  assert.deepEqual(parseWhere('me mostra Salvar'), { query: 'salvar', circle: false, whole: true })
})

test('other requests are left for the conversation', () => {
  for (const text of [
    '',
    'onde está?',
    'mostra isso',
    'circula',
    'show me everything',
    'mostra um resumo do que mudou hoje',
    'explica esta tela',
    'clica em Salvar',
    'onde está Salvar\nabre o Notas',
    'onde está o arquivo que eu mandei ontem para a equipe',
  ])
    assert.equal(parseWhere(text), null, text)
})

test('a whole label wins, then words inside one, and too many or none is no answer', () => {
  assert.deepEqual(found('onde está Configurações?', 'Configurações', 'Configurações da conta'), [
    'Configurações',
  ])
  assert.deepEqual(found('onde está a proposta?', 'Enviar proposta', 'Cancelar'), [
    'Enviar proposta',
  ])
  assert.deepEqual(found('onde está usuario', 'Esqueci o usuário…'), ['Esqueci o usuário…'])
  assert.equal(found('mostra a proposta', 'Enviar proposta'), undefined)
  assert.equal(found('onde está sal', 'Salvar'), undefined)
  assert.equal(found('onde está Editar', ...Array<string>(5).fill('Editar')), undefined)
  assert.equal(found('onde está Editar', ...Array<string>(4).fill('Editar'))?.length, 4)
})
