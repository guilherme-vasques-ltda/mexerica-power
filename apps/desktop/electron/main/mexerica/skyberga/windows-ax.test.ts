// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { windowsAx } from './windows-ax.ts'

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
