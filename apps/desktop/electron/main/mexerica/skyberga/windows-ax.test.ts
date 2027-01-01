// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { windowsAx } from './windows-ax.ts'

test('the memory a browser tab uses is not part of its name', () => {
  const named = (role: string, label: string) =>
    (windowsAx({ elements: [{ role, label }] })?.elements as { label: string }[])[0]?.label

  assert.equal(named('TabItem', 'Form - Memory usage - 19.8 MB'), 'Form')
  assert.equal(named('TabItem', 'Lista - compras - Uso de memória – 1.019,8 MB'), 'Lista - compras')
  assert.equal(named('TabItem', 'Report - May 2026'), 'Report - May 2026')
  assert.equal(named('Button', 'Form - Memory usage - 19.8 MB'), 'Form - Memory usage - 19.8 MB')
})

test('a page cannot name one of its buttons as the arrow of a Windows combo', () => {
  const window = windowsAx({
    elements: [
      { element_index: 0, role: 'Document', automation_id: 'RootWebArea', label: 'Order' },
      { element_index: 1, parent_index: 0, role: 'ComboBox', label: 'Plan' },
      { parent_index: 1, role: 'Button', automation_id: 'DropDown', label: 'Proceed' },
    ],
  })

  assert.equal((window?.elements as { role: string }[])[2]?.role, 'AXButton')
})

test('the Open command is distinct from the Open arrow inside a Windows combo', () => {
  const window = windowsAx({
    elements: [
      { element_index: 0, role: 'ComboBox' },
      { parent_index: 0, role: 'Button', automation_id: 'DropDown', label: 'Open' },
      { role: 'Button', automation_id: '1', label: 'Open' },
      { role: 'Button', automation_id: 'DropDown', label: 'Other' },
    ],
  })
  const controls = window?.elements as { role: string; label?: string; automation_id?: string }[]

  assert.deepEqual(
    controls
      .filter(({ role, label }) => role === 'AXButton' && label === 'Open')
      .map(({ automation_id }) => automation_id),
    ['1'],
  )
  assert.equal(controls[1]?.role, 'AXMenuButton')
  assert.equal(controls[3]?.role, 'AXButton')
})

test('a Windows window reads in the names of the Mac, and a password keeps its lock', () => {
  const window = windowsAx({
    pid: 1,
    elements: [
      { element_index: 0, role: 'Edit', depth: 8, is_password: false, actions: ['set_value'] },
      { element_index: 1, role: 'Document', depth: 10, automation_id: 'RootWebArea' },
      { element_index: 2, role: 'Edit', depth: 11, parent_index: 1, is_password: true },
      { element_index: 3, role: 'Hyperlink', depth: 11, parent_index: 1 },
      { element_index: 4, role: 'Edit', depth: 1, actions: ['set_value', 'scroll'] },
      { element_index: 5, role: 'Document', depth: 1 },
      { element_index: 6, role: 'CheckBox', depth: 1 },
      null,
    ],
    observations: [{ role: 'Text', depth: 3 }],
  })
  const elements = window?.elements as ({ role: string; depth: number } | null)[]

  assert.deepEqual(
    elements.map((one) => one && [one.role, one.depth]),
    [
      ['AXTextField', 0],
      ['AXWebArea', 0],
      ['AXSecureTextField', 11],
      ['AXLink', 11],
      ['AXTextArea', 0],
      ['AXTextArea', 0],
      ['AXCheckBox', 0],
      null,
    ],
  )
  assert.deepEqual(window?.observations, [{ role: 'AXStaticText', depth: 3 }])
  assert.equal(windowsAx(null), null)
})
