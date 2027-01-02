// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { decodeDriverAx } from './driver-ax.ts'
import { display } from './fake-reading.ts'
import { windowView } from './window-view.ts'

type Raw = { role: string; label?: string; parent_index?: number } & Record<string, unknown>

/** A window as the driver tells it, and then as the Agent is told. */
function told(raw: Raw[]) {
  const elements = raw.map((one, element_index) => ({
    element_index,
    depth: one.parent_index === undefined ? 0 : 1,
    ...one,
  }))
  const state = decodeDriverAx(
    {
      pid: 1,
      window_id: 2,
      snapshot_id: 'one',
      elements,
      total_element_count: elements.length,
    },
    { appPid: 1, windowId: 2 },
    { ...display, surfaceIdentity: 'w', windowTitle: 'Form', appName: 'App' },
    0,
  )

  assert.ok(state)

  return windowView(state)
}

test('an option says whether it is chosen, and its value wins over being selected', () => {
  const { controls } = told([
    { role: 'AXRadioButton', label: 'Friday', value: '0', selected: true },
    { role: 'AXRadioButton', label: 'Saturday', value: '1', selected: false },
    { role: 'AXCheckBox', label: 'News', checked: true },
    { role: 'AXCheckBox', label: 'Mixed', value: '2' },
    { role: 'AXButton', label: 'Book', value: '1' },
  ])

  assert.deepEqual(
    controls.map(({ label, on }) => [label, on]),
    [
      ['Friday', false],
      ['Saturday', true],
      ['News', true],
      ['Mixed', undefined],
      ['Book', undefined],
    ],
  )
})

test('an open menu lists what it shows, without the items only there while Option is held', () => {
  const item = (label: string, y: number) => ({
    role: 'AXMenuItem',
    label,
    parent_index: 0,
    frame: { x: 10, y, w: 200, h: 22 },
  })
  const { controls } = told([
    { role: 'AXMenu', label: 'Context' },
    { ...item('', 20), enabled: false },
    { ...item('', 20), enabled: false },
    item('Get Info', 20),
    item('Show Inspector', 20),
    item('Compress “Beach”', 42),
    item('Compress “Beach”', 42),
    item('Duplicate', 64),
    item('Duplicate Exactly', 64),
  ])

  assert.deepEqual(
    controls.filter(({ role }) => role === 'AXMenuItem').map(({ label }) => label),
    ['Get Info', 'Compress “Beach”', 'Duplicate'],
  )
})

test('the choices of a closed list are all still told', () => {
  const item = (label: string) => ({
    role: 'AXMenuItem',
    label,
    parent_index: 0,
    frame: { x: 10, y: 20, w: 200, h: 22 },
  })
  const { controls } = told([
    { role: 'AXPopUpButton', label: 'State' },
    item('Bahia'),
    item('Paraná'),
  ])

  assert.deepEqual(
    controls.filter(({ role }) => role === 'AXMenuItem').map(({ label }) => label),
    ['Bahia', 'Paraná'],
  )
})
