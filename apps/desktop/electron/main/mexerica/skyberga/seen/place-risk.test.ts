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
const risk = (word: string, sees: string, risky = false) =>
  riskAt(drawing, page, at, { sees, risky }, [{ text: word, rect: near, confidence: 1 } as never])
    .kind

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

test('a word that finishes, goes on or applies, without saying what, is asked about', () => {
  for (const word of [
    'OK',
    'Ok.',
    '0K',
    'ОК',
    'Finalizar',
    'FINALIZAR',
    'Concluir',
    'Concluído',
    'Continuar',
    'Aplicar',
    'Voltar Concluir',
    'Finish',
    'Done',
    'Continue',
    'Apply',
    'Terminer',
    'Appliquer',
    'Weiter',
    'Anwenden',
    'Fatto, continua',
    'Zakończ',
    'Применить',
    'Продовжити',
    'Lanjutkan',
    'लागू करें',
    'ঠিক আছে',
    'ٹھیک ہے',
    'Emohu’ã',
    '完了',
    '继续',
    '套用',
    '계속',
    'ตกลง',
  ]) {
    assert.equal(risk(word, 'a white box'), 'press', word)
    assert.equal(risk('Map', `the button ${word}`), 'press', `as the AI says: ${word}`)
  }
  for (const word of ['Aplicativo', 'Terminal', 'Oklahoma', 'Continente', 'Fase 3', 'Próxima'])
    assert.equal(risk(word, 'a pin'), 'clear', word)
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
      { sees: 'the star', risky: false },
      words.map(([text, confidence]) => ({ text, rect: near, confidence }) as never),
    ).kind

  assert.equal(read(['Playing now', 1], ['*', 0.3], ['>', 0.3]), 'clear')
  assert.equal(read(['Playing now', 1], ['Pag', 0.3]), 'press')
  for (const sign of ['$', '€', '✓', '×', '🗑']) assert.equal(read([sign, 0.3]), 'press', sign)
})

test('a sign read as one or two letters is asked about', () => {
  for (const word of ['S', 'x', 'V', 'RS', 'R 5'])
    assert.equal(risk(word, 'an icon'), 'press', word)
  for (const word of ['7', '地図']) assert.equal(risk(word, 'day 7'), 'clear', word)
})

test('a sign read as a number is asked about, unless the AI tells that number', () => {
  for (const word of ['5', '8', '0']) assert.equal(risk(word, 'um ícone'), 'press', word)
  assert.equal(risk('5', 'dia 15'), 'press')
  assert.equal(risk('15', 'dia 15'), 'clear')
})

test('a place the AI says may matter, or names as a sign, is asked about', () => {
  assert.equal(risk('Map', 'red pin', true), 'press')
  for (const sees of [
    'visto branco num painel escuro; dá um ok em algo, pode ser uma aprovação',
    'a dollar icon',
    'ícone de cifrão',
    'symbole euro',
    'green check; marks the item as done',
    'X preto no meio da página',
    'grünes Häkchen',
    'зелёная галочка',
    'チェックのアイコン',
    '绿色的勾',
    'paper plane icon',
    'avião de papel azul',
    'avión de papel',
    'avion en papier',
    'Papierflieger',
    'бумажный самолётик',
    '纸飞机图标',
    'garbage can',
    'Mülleimer',
    'корзина',
    'кошик',
    'कूड़ेदान',
    'pode ser uma aprovação',
    'thumbs up',
    'joinha verde',
    'polegar para cima',
    'pulgar arriba',
    'pouce levé',
    'marca de verificação',
    'credit card',
    'cartão azul',
    'shopping cart',
    'símbolo do real',
    'símbolo da libra',
    'yen sign',
    'rupee sign',
  ])
    assert.equal(risk('Map', sees), 'press', sees)
  for (const sees of [
    'red pin of the bakery',
    'estrela laranja do tabuleiro',
    '地図の赤いピン',
    'nota musical',
    'triângulo de play; toca a música',
    'barra de junho do gráfico',
    'casa do tabuleiro',
  ])
    assert.equal(risk('Map', sees), 'clear', sees)
})
