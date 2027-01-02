// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The screens of the fixture are of an invented chat, as Safari, Chrome and an app gave them on a Mac.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { besideOf, placesOf } from './message-beside.ts'

import type { Around } from './message-beside.ts'

type Screen = Around & { case: string; drawn: Around['field'][] }
const screens = JSON.parse(
  readFileSync(new URL('./fixtures/message-beside.json', import.meta.url), 'utf8'),
) as Screen[]
const screen = (name: string) => screens.find((one) => one.case === name)!

test('a message of text alone is told from one with something beside it', () => {
  const plain = screens.filter((one) => / (?:v=)?nada/u.test(one.case))

  assert.equal(plain.length, 8)
  for (const one of plain) assert.deepEqual(besideOf(one).names, [], one.case)
  for (const one of screens)
    if (!plain.includes(one)) assert.notDeepEqual(besideOf(one).names, [], one.case)
})

test('what goes too has its name, and without one it is not known', () => {
  for (const [name, files] of [
    ['Safari v=foto-nome', ['praia.jpg']],
    ['Safari v=arquivo-lista', ['contrato final.docx', 'praia.jpg']],
    ['Safari v=foto-sem-nome', null],
    ['Chrome v=arquivo-so-texto', ['relatorio.pdf']],
    ['Chrome v=arquivo&k=sem&p=email', ['relatorio.pdf']],
    ['Chrome v=resposta', ['Ana · Você vem amanhã?']],
    ['Chrome v=foto-sem-botao', null],
    ['Chrome v=video', null],
    ['Native dois abaixo', ['praia.jpg', 'contrato final.docx']],
    ['Native foto-x-mudo', null],
  ] as const)
    assert.deepEqual(besideOf(screen(name)).names, files, name)
})

test('a photo that only the picture of the window shows is not known', () => {
  const one = screen('Native foto-desenhada-muda')

  assert.deepEqual(besideOf({ ...one, drawn: null }).names, [])
  assert.equal(besideOf(one).names, null)
})

test('a button alone over the field, with no name, is enough to doubt', () =>
  assert.equal(besideOf({ ...screen('Chrome v=foto-alt-vazio-x-mudo'), drawn: null }).names, null))

test('what was not read to the end is not known', () =>
  assert.equal(besideOf({ ...screen('Chrome v=nada'), whole: false }).names, null))

test('the mark changes with what is beside the field, and not with the same screen', () => {
  const marks = ['Chrome v=nada', 'Chrome v=foto-nome', 'Chrome v=arquivo', 'Chrome v=video'].map(
    (name) => besideOf(screen(name)).mark,
  )

  assert.equal(new Set(marks).size, marks.length)
  assert.equal(besideOf(screen('Chrome v=arquivo')).mark, marks[2])
  // Another photo with the same name.
  const photo = screen('Chrome v=foto-nome')
  const other = photo.items.map((one) => (one.name === 'praia.jpg' ? { ...one, source: 'b' } : one))

  assert.notEqual(besideOf({ ...photo, items: other }).mark, marks[1])
})

test('the picture is taken inside the window, and a holder hides nothing in it', () => {
  const one = screen('Chrome v=foto-nome')
  const { bounds, known } = placesOf(one, { x: 20, y: 300.5, width: 900, height: 400 })

  assert.deepEqual(bounds, { x: 20, y: 301, width: 900, height: 399 })
  assert.equal(known.length, 1 + one.items.filter(({ role }) => role !== 'AXGroup').length)
})
