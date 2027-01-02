// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The screens of the fixture are of an invented chat, as Safari, Chrome and an app gave them on a Mac.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { besideOf, placesOf } from './message-beside.ts'

import type { Around, AroundItem } from './message-parts.ts'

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

const place = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })
const near = { level: 1, before: true }
const field = place(100, 600, 600, 28)

/** Files one under the other, `away` from the field. */
function files(
  remover: string | null,
  count = 2,
  away = 10,
  kind = '',
  called = (at: number) => `nota ${at}.pdf`,
) {
  const top = 600 - away - count * 50
  const list = { ...near, role: 'AXGroup', ...place(100, top, 600, count * 50) }
  const rows = Array.from({ length: count }, (_, at) => {
    const y = top + at * 50
    const row = { ...near, parent: 0, role: 'AXGroup', ...place(100, y, 600, 44) }
    const parent = 1 + at * (2 + Number(remover !== null) + Number(!!kind))
    const name = { ...near, parent, role: 'AXStaticText', text: called(at + 1) }
    const button = { ...near, parent, role: 'AXButton', name: remover ?? '' }

    return [
      row,
      { ...name, ...place(110, y + 4, 90, 18) },
      ...(kind ? [{ ...name, text: kind, ...place(110, y + 24, 90, 16) }] : []),
      ...(remover === null ? [] : [{ ...button, ...place(660, y + 10, 24, 24) }]),
    ]
  })

  return { field, whole: true, drawn: [], items: [list, ...rows.flat()] }
}

test('files one under the other are not taken for the conversation', () => {
  for (const remover of [null, '', 'Fechar', 'Remover'])
    for (const count of [1, 2, 3])
      assert.equal(besideOf(files(remover, count)).names?.length, count, `${remover} ${count}`)
})

test('a file that can be taken away is never passed over for being far', () => {
  for (const away of [10, 48, 49, 80, 200])
    assert.notDeepEqual(besideOf(files('Remover', 1, away)).names, [], String(away))
})

test('a file that also says its kind or how far it is stays in the question', () => {
  for (const remover of [null, ''])
    for (const kind of ['PDF', '3 páginas · PDF', 'Enviando…', '100%', 'Documento'])
      assert.notDeepEqual(besideOf(files(remover, 2, 10, kind)).names, [], `${remover} ${kind}`)
})

test('files whose name has no ending, and a list with a title, are not the conversation', () => {
  for (const remover of [null, ''])
    for (const count of [2, 3]) {
      const plain = files(remover, count, 10, 'PDF', (at) => `contrato final ${at}`)

      assert.equal(besideOf(plain).names?.[0], 'contrato final 1 · PDF')
      assert.equal(besideOf(plain).names?.length, count)
      for (const title of ['Anexos (2)', '2 arquivos']) {
        const named = files(remover, count)
        const [list, ...rows]: AroundItem[] = named.items
        const head = { ...near, parent: 0, role: 'AXGroup', ...place(100, list!.y - 30, 600, 24) }
        const text = { ...near, parent: 1, role: 'AXStaticText', text: title }
        const items = [
          { ...list!, y: list!.y - 30, height: list!.height + 30 },
          head,
          { ...text, ...place(110, list!.y - 28, 90, 18) },
          ...rows.map((one) => ({ ...one, parent: one.parent ? one.parent + 2 : 0 })),
        ]

        assert.notDeepEqual(besideOf({ ...named, items }).names, [], `${title} ${remover} ${count}`)
      }
    }
})
