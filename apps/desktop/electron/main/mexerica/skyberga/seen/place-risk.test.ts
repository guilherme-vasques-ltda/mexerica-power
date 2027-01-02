import assert from 'node:assert/strict'
import { test } from 'node:test'

import { riskAt } from './place-risk.ts'

import type { AxSnapshot } from '../ax-resolver.ts'

const page = { x: 0, y: 0, width: 1000, height: 700 }
const at = { x: 500, y: 400 }
const near = { x: 450, y: 390, width: 100, height: 20 }
const node = (index: number, role: string, label: string | undefined, frame: typeof page) => ({
  index,
  parent_index: index ? 0 : null,
  depth: index ? 1 : 0,
  role,
  label,
  frame,
  element_token: `t:${String(index)}`,
})
/** A drawing with controls around it that have a name. */
const drawing = {
  nodes: [
    node(0, 'AXWebArea', 'Board', page),
    ...['Home', 'Help', 'Account'].map((name, place) =>
      node(place + 1, 'AXButton', name, { x: place * 80, y: 0, width: 70, height: 30 }),
    ),
    node(4, 'AXImage', undefined, { x: 0, y: 56, width: 1000, height: 640 }),
  ],
} as unknown as AxSnapshot
const risk = (word: string, sees: string) =>
  riskAt(drawing, page, at, sees, [{ text: word, rect: near, confidence: 1 } as never]).kind

test('a word of a drawing that sends, pays, deletes, approves or undoes is asked about', () => {
  for (const word of [
    'Enviar',
    'Pagar',
    'Apagar',
    'Aprovar',
    'Comprar',
    'Excluir',
    'Transferir',
    'Publicar',
    'Assinar',
    'Confirmar pedido',
    'Autorizar',
    'Aceitar',
    'Recusar',
    'Cancelar',
    'Approve',
    'Genehmigen',
    '承認',
  ]) {
    assert.equal(risk(word, 'a button'), 'press', word)
    assert.equal(risk('abc', `the button ${word}`), 'press', `as the AI says: ${word}`)
  }
})

test('an ordinary word of a drawing is not', () => {
  for (const word of ['Padaria', 'Farmácia', 'março', 'Rotas'])
    assert.equal(risk(word, `the pin of ${word}`), 'clear', word)
})

test('an icon read as a sign is no word, and letters not really read are asked about', () => {
  const read = (...words: [string, number][]) =>
    riskAt(
      drawing,
      page,
      at,
      'the star',
      words.map(([text, confidence]) => ({ text, rect: near, confidence }) as never),
    ).kind

  assert.equal(read(['Playing now', 1], ['*', 0.3], ['>', 0.3]), 'clear')
  assert.equal(read(['Playing now', 1], ['Pag', 0.3]), 'press')
  for (const sign of ['$', '€', '✓', '×', '🗑']) assert.equal(read([sign, 0.3]), 'press', sign)
})

test('a sign read as one or two letters is asked about', () => {
  for (const word of ['S', 'x', 'V', 'RS', 'R 5'])
    assert.equal(risk(word, 'an icon; likes the song'), 'press', word)
  for (const word of ['7', '地図']) assert.equal(risk(word, 'an icon; picks it'), 'clear', word)
})

test('with no word on it, a place whose use the AI does not tell is asked about', () => {
  const away = { x: 450, y: 340, width: 100, height: 20 }
  const told = (sees: string) =>
    riskAt(drawing, page, at, sees, [{ text: 'Map', rect: away, confidence: 1 } as never]).kind

  for (const sees of ['um ícone', 'an icon with a dollar sign', 'アイコン', 'an icon; ?', ''])
    assert.equal(told(sees), 'press', sees)
  for (const sees of ['red pin; picks the place', '赤いピン；場所を選ぶ'])
    assert.equal(told(sees), 'clear', sees)
})

test('a sign read as a number is asked about, unless the AI tells its use', () => {
  for (const digit of ['5', '8', '7', '0', '1'])
    for (const sees of ['a dollar icon', 'ícone de cifrão', 'um ícone', 'an icon;'])
      assert.equal(risk(digit, sees), 'press', `${digit}: ${sees}`)
  assert.equal(risk('7', 'day 7; picks it'), 'clear')
})
