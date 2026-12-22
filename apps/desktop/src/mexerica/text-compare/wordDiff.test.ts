import assert from 'node:assert/strict'
import { test } from 'node:test'

import { readableLine } from './lineDiff.ts'
import { compareLabel, compareTexts, countRows } from './wordDiff.ts'

import type { Part, Row } from './wordDiff.ts'

const marked = (parts: Part[] | undefined) =>
  (parts ?? []).filter((part) => part.changed).map((part) => part.text)

function onlyChange(before: string, after: string) {
  const rows = compareTexts(before, after).filter((row) => row.kind !== 'same')

  assert.equal(rows.length, 1)
  const row = rows[0]!

  assert.equal(row.kind, 'changed')
  const parts = row.kind === 'changed' ? row.parts : null

  assert.ok(parts)

  return [marked(parts.before), marked(parts.after)]
}

/** The rows and their parts put back together must give both texts, character by character. */
function assertRebuilds(before: string, after: string) {
  const rows = compareTexts(before, after)
  const side = (name: 'before' | 'after') =>
    rows.flatMap((row) => (name in row ? [(row as Record<typeof name, string>)[name]] : []))

  assert.equal(side('before').join('\n'), before)
  assert.equal(side('after').join('\n'), after)
  for (const row of rows)
    if (row.kind === 'changed' && row.parts) {
      const join = (parts: Part[]) => parts.map((part) => part.text).join('')

      assert.equal(join(row.parts.before), readableLine(row.before).plain)
      assert.equal(join(row.parts.after), readableLine(row.after).plain)
    }

  return rows
}
const kinds = (rows: Row[]) => rows.map((row) => row.kind)

test('one number changed marks only that number on each side', () => {
  assert.deepEqual(onlyChange('O prazo é de 30 dias.', 'O prazo é de 45 dias.'), [['30'], ['45']])
  assert.deepEqual(onlyChange('Valor: R$ 1.500,00', 'Valor: R$ 1.750,00'), [
    ['1.500,00'],
    ['1.750,00'],
  ])
})

test('a word, punctuation or capital letter is marked alone, and close changes join over the space', () => {
  assert.deepEqual(onlyChange('o gato dorme aqui', 'o cão dorme aqui'), [['gato'], ['cão']])
  assert.deepEqual(onlyChange('Tudo certo.', 'Tudo certo!'), [['.'], ['!']])
  assert.deepEqual(onlyChange('ver o Contrato', 'ver o contrato'), [['Contrato'], ['contrato']])
  assert.deepEqual(
    onlyChange('pagar em duas vezes sem juros', 'pagar em três parcelas sem juros'),
    [['duas vezes'], ['três parcelas']],
  )
  assert.deepEqual(onlyChange('fim', 'fim do texto'), [[], ['do texto']])
})

test('lines that read the same are one formatting change: bold, heading, spaces and accents', () => {
  for (const [before, after] of [
    ['prazo de **30** dias', 'prazo de 30 dias'],
    ['# Título', 'Título'],
    ['um  dois', 'um dois'],
    ['fim', 'fim  '],
    ['caf\u00e9', 'cafe\u0301'],
  ] as const)
    assert.deepEqual(kinds(assertRebuilds(before, after)), ['formatting'])
})

test('equal, empty and unlike texts', () => {
  assert.deepEqual(kinds(compareTexts('igual', 'igual')), ['same'])
  assert.deepEqual(kinds(compareTexts('', '')), ['same'])
  assert.deepEqual(kinds(assertRebuilds('o gato dorme', 'reunião amanhã cedo')), [
    'removed',
    'added',
  ])
  assert.deepEqual(countRows(assertRebuilds('a\nb', 'a\nb\nc')), {
    changed: 0,
    added: 1,
    removed: 0,
  })
})

test('several changed lines in a row are matched with their own new line, across blank lines too', () => {
  const rows = assertRebuilds(
    'prazo de 30 dias\n\nmulta de 2 por cento\nfim',
    'prazo de 45 dias\n\ncláusula totalmente inédita\n\nmulta de 5 por cento\nfim',
  )

  assert.deepEqual(kinds(rows), ['changed', 'same', 'added', 'added', 'changed', 'same'])
  assert.deepEqual(countRows(rows), { changed: 2, added: 2, removed: 0 })
})

test('languages without spaces, right to left text and emoji are split where a reader would', () => {
  assert.deepEqual(onlyChange('会議は月曜日です', '会議は火曜日です'), [['月曜日'], ['火曜日']])
  assert.deepEqual(onlyChange('ฉันชอบแมวมาก', 'ฉันชอบหมามาก'), [['แมว'], ['หมา']])
  assert.deepEqual(onlyChange('مدت 30 دن ہے', 'مدت 45 دن ہے'), [['30'], ['45']])
  assert.deepEqual(onlyChange('Equipe 👩‍👩‍👧 pronta', 'Equipe 👨‍👩‍👦 pronta'), [['👩‍👩‍👧'], ['👨‍👩‍👦']])
})

test('markup in the text stays text', () => {
  const rows = assertRebuilds('<b>oi</b> 1', '<b>oi</b> 2')

  assert.deepEqual(kinds(rows), ['changed'])
})

test('a title is always one changed line, whole when nothing is alike', () => {
  const renamed = compareLabel('# Plano', '# Contrato final')

  assert.equal(renamed.kind === 'changed' && renamed.parts, null)
  const edited = compareLabel('# Plano 2026', '# Plano 2027')

  assert.deepEqual(edited.kind === 'changed' && marked(edited.parts?.after), ['2027'])
})

test('random edits always rebuild both texts', () => {
  const words = [
    'prazo',
    '30',
    '**dias**',
    '',
    ' ',
    '- item',
    '# T',
    '会議',
    '👍',
    '\t',
    'e\u0301',
    '\r',
  ]
  let seed = 7
  const next = (max: number) => {
    seed = (seed * 48271) % 2147483647

    return seed % max
  }
  const text = () =>
    Array.from({ length: next(12) }, () =>
      Array.from({ length: next(6) }, () => words[next(words.length)]).join(' '),
    ).join('\n')

  for (let n = 0; n < 500; n += 1) assertRebuilds(text(), text())
})

test('documents at the Drive limit are compared without freezing', () => {
  const line = (n: number, days: number) =>
    `Cláusula ${String(n)}: o prazo é de ${String(days)} dias.`
  const lines = (days: number) =>
    Array.from({ length: 6000 }, (_, n) => line(n, days))
      .join('\n')
      .slice(0, 250_000)
  const huge = (word: string) => `${word} texto corrido `.repeat(12_000).slice(0, 250_000)

  for (const [name, before, after] of [
    ['every line changed', lines(30), lines(45)],
    ['one enormous line', huge('um'), huge('dois')],
    ['nothing in common', lines(30), 'xyz\n'.repeat(60_000)],
  ] as const) {
    const start = performance.now()

    assertRebuilds(before, after)
    const spent = performance.now() - start

    console.log(`${name}: ${spent.toFixed(0)} ms`)
    assert.ok(spent < 5_000, `${name} took ${spent.toFixed(0)} ms`)
  }
})
