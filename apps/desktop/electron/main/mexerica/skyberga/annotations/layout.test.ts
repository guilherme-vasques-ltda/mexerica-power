// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { explanationSteps, pointLabels, textMark } from './layout.ts'

import type { AxSnapshot, Node } from '../ax-snapshot.ts'

type Bounds = NonNullable<Node['frame']>

const size = { width: 390, height: 205 }
const frame = { x: 150, y: 313, ...size }

function button(title: string, x: number, width: number, index: number): Node {
  return {
    title,
    index,
    parent_index: null,
    depth: 0,
    role: 'AXButton',
    frame: { x: frame.x + x, y: frame.y + 157, width, height: 28 },
  }
}

function snapshot(nodes: readonly Node[]): AxSnapshot {
  return {
    nodes,
    windowFrame: frame,
    window_id: 4,
    pid: 7,
    displayId: 'screen',
    snapshot_id: 'sample',
    surfaceIdentity: 'surface',
    appName: 'Fixture',
    windowTitle: 'Test',
    frontmost: true,
    observedAt: 0,
    scale: 1,
  }
}

test('places three numbered badges without covering nearby controls', () => {
  const nodes = [
    button('Abrir', 42, 78, 1),
    button('Revisar', 151, 78, 2),
    button('Salvar', 265, 95, 3),
  ]
  const steps = explanationSteps(snapshot(nodes), size)

  assert.deepEqual(
    steps.map(({ mark }) => mark.k),
    [1, 2, 3],
  )
  assert.deepEqual(
    steps.map(({ title }) => title),
    ['Abrir', 'Revisar', 'Salvar'],
  )
  for (const { mark } of steps) {
    const { x: stepX, y: stepY } = mark

    assert.ok(typeof stepX === 'number' && typeof stepY === 'number')
    for (const node of nodes) {
      assert.ok(node.frame)
      const { x, y, width, height } = node.frame
      const localX = x - frame.x
      const localY = y - frame.y

      assert.ok(
        stepX + 13 <= localX ||
          stepX - 13 >= localX + width ||
          stepY + 13 <= localY ||
          stepY - 13 >= localY + height,
      )
    }
  }
})

function gap(a: Bounds, b: Bounds) {
  return Math.hypot(
    Math.max(0, b.x - a.x - a.width, a.x - b.x - b.width),
    Math.max(0, b.y - a.y - a.height, a.y - b.y - b.height),
  )
}

/** Where each number went, next to the local bounds of its own control. */
function numbered(nodes: readonly Node[]) {
  const steps = explanationSteps(snapshot(nodes), size)
  const local = nodes.flatMap(({ title, frame: bounds }) =>
    bounds ? [{ title, ...bounds, x: bounds.x - frame.x, y: bounds.y - frame.y }] : [],
  )

  return steps.map(({ title, mark }) => {
    const { x, y } = mark

    assert.ok(typeof x === 'number' && typeof y === 'number')
    const badge = { x: x - 11, y: y - 11, width: 22, height: 22 }
    const own = local.find((node) => node.title === title)

    assert.ok(own)
    for (const other of local)
      if (other !== own) assert.ok(gap(badge, other) > gap(badge, own), `${title} / ${other.title}`)

    const sides = { left: x < own.x, right: x > own.x + own.width, above: y < own.y }

    return { title, side: Object.entries(sides).find(([, there]) => there)?.[0] }
  })
}

test('every number takes the same side and stays closest to its own button', () => {
  const sentence = {
    ...button('Relatório pronto', 24, 342, 9),
    role: 'AXStaticText',
    frame: { x: frame.x + 24, y: frame.y + 112, width: 342, height: 38 },
  }

  assert.deepEqual(
    numbered([
      sentence,
      button('Abrir', 42, 78, 1),
      button('Revisar', 151, 78, 2),
      button('Salvar', 265, 95, 3),
    ]),
    [
      { title: 'Abrir', side: 'left' },
      { title: 'Revisar', side: 'left' },
      { title: 'Salvar', side: 'left' },
    ],
  )
})

test('a tight row puts every number above, never one on each side', () => {
  assert.deepEqual(
    numbered([
      button('Abrir', 42, 78, 1),
      button('Revisar', 132, 78, 2),
      button('Salvar', 265, 95, 3),
    ]),
    [
      { title: 'Abrir', side: 'above' },
      { title: 'Revisar', side: 'above' },
      { title: 'Salvar', side: 'above' },
    ],
  )
})

test('a list against the window edge is numbered on its right, all of it', () => {
  const rows = ['Geral', 'Aparência', 'Teclado'].map((title, i) => ({
    ...button(title, 10, 150, i),
    frame: { x: frame.x + 10, y: frame.y + 40 + i * 32, width: 150, height: 28 },
  }))

  assert.deepEqual(
    numbered(rows).map(({ side }) => side),
    ['right', 'right', 'right'],
  )
})

test('a field or a button that is off keeps its place clear too', () => {
  const save = button('Salvar', 265, 95, 1)
  const field = { ...button('', 230, 34, 2), role: 'AXTextField' }
  const off = { ...button('Enviar', 230, 34, 2), enabled: false }

  for (const neighbor of [field, off])
    assert.deepEqual(numbered([neighbor, save]), [{ title: 'Salvar', side: 'above' }])
})

test('a heading and the link inside it get one number', () => {
  const heading = { ...button('Notícias', 60, 200, 1), role: 'AXHeading' }
  const link = { ...button('Notícias de hoje', 60, 120, 2), role: 'AXLink' }

  assert.deepEqual(
    explanationSteps(snapshot([heading, link]), size).map(({ title }) => title),
    ['Notícias'],
  )
})

test('uses the button bounds, not a nearby sentence or a control off the window', () => {
  const save = button('Salvar', 265, 95, 1)
  const sentence = { ...button('Relatório pronto para salvar', 20, 200, 2), role: 'AXStaticText' }
  const outside = button('Salvar', 400, 95, 3)

  assert.deepEqual(pointLabels(snapshot([save, sentence, outside])), [
    { text: 'Salvar', rect: save.frame, windowId: 4 },
  ])
})

test('loose writing moves away from the actual floating bar, or leaves the screen alone', () => {
  const top = { x: frame.x + 30, y: frame.y + 34, width: 320, height: 48 }

  assert.deepEqual(textMark('olá', snapshot([]), size, top), [
    { op: 'text', x: 18, y: 157, text: 'olá' },
  ])
  assert.deepEqual(textMark('olá', snapshot([]), size, frame), [])
})

test('writing beside a named item uses nearby space before taking a corner', () => {
  const item = button('Conferidos', 100, 80, 1)
  const target = { x: frame.x + 130, y: frame.y + 70, width: 80, height: 28 }

  assert.deepEqual(textMark('Aqui ficam os recibos', snapshot([item]), size, null, target), [
    { op: 'text', x: 130, y: 107, text: 'Aqui ficam os recibos' },
  ])
})

test('a note stays under its item when the floating bar covers the first free slot', () => {
  const windowFrame = { x: 0, y: 31, width: 1024, height: 679 }
  const anchor = { x: 331, y: 97, width: 64, height: 64 }
  const hud = { x: 290, y: 0, width: 444, height: 181 }
  const folders = [219, 331, 443].map((x, index) => ({
    ...button(String(index), x, 64, index),
    role: 'AXImage',
    frame: { ...anchor, x },
  }))
  const desktop = { ...snapshot(folders), windowFrame }
  const text = 'Aqui ficam seus recibos'

  assert.deepEqual(textMark(text, desktop, windowFrame, hud, anchor), [
    { op: 'text', x: 331, y: 170, text },
  ])
})

test('wide letters reserve the lines they take', () => {
  const low = { x: frame.x + 30, y: frame.y, width: 320, height: 60 }
  const [mark] = textMark('明日の午後三時に会議室で報告書を確認する', snapshot([]), size, low)

  assert.ok(mark?.op === 'text' && mark.y === size.height - 48 - 18)
})
