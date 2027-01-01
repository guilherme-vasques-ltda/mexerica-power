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

test('an editor open over the window is told, and a panel with nothing to write in is not', () => {
  const field = { role: 'AXTextField', label: 'Title' }

  assert.equal(told([{ role: 'AXPopover' }, { ...field, parent_index: 0 }]).editorOpen, true)
  assert.equal(told([{ role: 'AXPopover' }, field]).editorOpen, undefined)
  assert.equal(
    told([{ role: 'AXPopover' }, { role: 'AXStaticText', label: 'At 9:30', parent_index: 0 }])
      .editorOpen,
    undefined,
  )
})
