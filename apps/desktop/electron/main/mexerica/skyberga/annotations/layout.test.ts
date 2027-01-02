// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { explanationSteps, pointLabels, textMark } from './layout.ts'

import type { AxSnapshot, Node } from '../ax-snapshot.ts'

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
