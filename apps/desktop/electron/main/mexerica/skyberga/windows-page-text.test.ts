// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'
import { decodeDriverAx } from './driver-window.ts'
import { sightOf } from './window-view.ts'
import { windowsAx } from './windows-ax.ts'

const at = { appPid: 17, windowId: 18 }
const metadata = {
  appName: 'Microsoft Edge',
  windowTitle: 'Inventory probe',
  bundleId: 'msedge.exe',
  site: 'https://inventory.example',
  frontmost: true,
  displayId: '1',
  scale: 1,
  windowFrame: { x: 0, y: 0, width: 800, height: 600 },
  surfaceIdentity: '17:18:123456',
}

test('Edge keeps page choices and their state visible without exporting other combo children', () => {
  const basic = { in_web_content: true, depth: 1 }
  const rows = [
    { ...basic, element_index: 1, role: 'Document', automation_id: 'RootWebArea' },
    {
      ...basic,
      element_index: 2,
      parent_index: 1,
      role: 'ComboBox',
      label: 'Etiqueta',
      value: 'Violeta',
      actions: ['expand', 'set_value'],
      frame: { x: 10, y: 10, w: 100, h: 20 },
    },
    {
      ...basic,
      element_index: 3,
      parent_index: 2,
      role: 'ListItem',
      label: 'Violeta',
      selected: true,
      actions: ['invoke', 'select'],
      frame: { x: 10, y: 40, w: 100, h: 20 },
    },
    { ...basic, element_index: 4, parent_index: 2, role: 'Text', label: 'Typed draft' },
    {
      ...basic,
      element_index: 5,
      parent_index: 1,
      role: 'List',
      label: 'Capa',
      frame: { x: 200, y: 10, w: 100, h: 100 },
    },
    {
      ...basic,
      element_index: 6,
      parent_index: 5,
      role: 'ListItem',
      label: 'Turquesa',
      actions: ['select'],
      selected: false,
      frame: { x: 200, y: 30, w: 100, h: 20 },
    },
    {
      ...basic,
      element_index: 7,
      parent_index: 5,
      role: 'ListItem',
      label: 'Bordô',
      actions: ['select'],
      selected: true,
      frame: { x: 200, y: 100, w: 100, h: 20 },
    },
    {
      ...basic,
      element_index: 8,
      parent_index: 1,
      role: 'ComboBox',
      label: 'Password',
      value: 'not for the agent',
      is_password: true,
      actions: ['expand', 'set_value'],
    },
  ]
  const sample = decodeDriverAx(
    windowsAx({
      pid: at.appPid,
      window_id: at.windowId,
      snapshot_id: 'choices',
      total_element_count: rows.length,
      elements: rows,
    }),
    at,
    { ...metadata, bundleId: 'msedge' },
    10,
    undefined,
    true,
  )!

  assert.equal(sample.nodes.find(({ index }) => index === 3)?.selected, undefined)
  assert.equal(sample.nodes.find(({ index }) => index === 7)?.enabled, false)
  const { controls } = sightOf(sample).screen

  assert.ok(
    controls.some(
      (one) => one.role === 'AXComboBox' && one.label === 'Etiqueta' && one.text === 'Violeta',
    ),
  )
  assert.ok(
    controls.some((one) => one.role === 'AXRow' && one.label === 'Violeta' && one.on === true),
  )
  assert.ok(
    controls.some((one) => one.role === 'AXRow' && one.label === 'Turquesa' && one.on === false),
  )
  assert.ok(!JSON.stringify(controls).match(/Typed draft|Bordô|not for the agent/u))
})
const elements = [
  { element_index: 14, role: 'Document', automation_id: 'RootWebArea' },
  {
    element_index: 17,
    role: 'Edit',
    label: 'Requester',
    automation_id: 'requester',
    is_password: false,
    parent_index: 14,
    depth: 1,
    in_web_content: true,
  },
  {
    element_index: 18,
    role: 'Edit',
    label: 'secret value',
    value: 'secret value',
    is_password: true,
    parent_index: 14,
    depth: 1,
    in_web_content: true,
  },
  {
    element_index: 19,
    role: 'Edit',
    label: 'field value',
    value: 'field value',
    is_password: false,
    parent_index: 14,
    depth: 1,
    in_web_content: true,
  },
  {
    element_index: 20,
    role: 'Spinner',
    label: 'Test number',
    parent_index: 14,
    depth: 1,
    in_web_content: true,
  },
  {
    element_index: 21,
    role: 'Group',
    actions: ['set_value'],
    parent_index: 14,
    depth: 1,
    in_web_content: true,
  },
  {
    element_index: 22,
    role: 'Group',
    actions: ['text'],
    parent_index: 14,
    depth: 1,
    in_web_content: true,
  },
]
const observations = [
  { role: 'Text', label: 'Available inventory', parent_index: 14, in_web_content: true },
  { role: 'Table', label: 'Parts stock', parent_index: 14, in_web_content: true },
  { role: 'DataItem', label: 'Blue sprocket', parent_index: 14, in_web_content: true },
  { role: 'DataItem', label: '47 units', parent_index: 14, in_web_content: true },
  { role: 'Text', label: 'chrome text', parent_index: 14 },
  { role: 'Text', label: 'typed text', parent_index: 17, in_web_content: true },
  { role: 'Text', label: 'password text', parent_index: 18, in_web_content: true },
  { role: 'Text', value: 'unlabelled value', parent_index: 14, in_web_content: true },
  { role: 'Text', label: '482913', parent_index: 20, in_web_content: true },
  { role: 'Text', label: 'editor draft', parent_index: 21, in_web_content: true },
  { role: 'Text', label: 'rich draft', parent_index: 22, in_web_content: true },
]
const read = (seen: object[], window = metadata) => {
  const reading = decodeDriverAx(
    windowsAx({
      pid: at.appPid,
      window_id: at.windowId,
      snapshot_id: 's1',
      total_element_count: elements.length,
      elements,
      observations: seen,
    }),
    at,
    window,
    100,
  )

  assert.ok(reading)

  return sightOf(reading)
}

test('Edge shows page text independently of actionable controls and destination evidence', () => {
  const withText = read(observations)
  const withoutText = read([])

  assert.deepEqual(
    { ...withText.screen },
    {
      ...withoutText.screen,
      pageText: ['Available inventory', 'Parts stock', 'Blue sprocket', '47 units', 'Requester'],
    },
  )
  assert.deepEqual(withText.names, withoutText.names)
  assert.deepEqual(withText.pageTexts, withoutText.pageTexts)
  assert.equal(withText.content, withoutText.content)
})

test('a window without a verified site never exports renderer observations', () => {
  const noSite = { ...metadata, site: '' }

  assert.deepEqual(read(observations, noSite).screen, read([], noSite).screen)
})

test('Windows page text is capped and flags that more was found', () => {
  const { screen } = read(Array.from({ length: 180 }, () => observations[0]!))

  assert.equal(screen.pageText?.length, 150)
  assert.equal(screen.pageTextMore, true)
  assert.equal(screen.more, false)
})

test('only the fixed labels of editable Edge controls appear in the displayed controls', () => {
  const elements = [
    { element_index: 1, role: 'Document', automation_id: 'RootWebArea' },
    {
      element_index: 2,
      role: 'Group',
      label: 'rich draft',
      actions: ['text'],
      parent_index: 1,
      depth: 1,
    },
    { element_index: 3, role: 'Text', label: 'rich draft', parent_index: 2, depth: 2 },
    {
      element_index: 4,
      role: 'Spinner',
      label: '482913',
      value: '482913',
      parent_index: 1,
      depth: 1,
    },
    { element_index: 5, role: 'Text', label: '482913', parent_index: 4, depth: 2 },
    {
      element_index: 6,
      role: 'Spinner',
      label: 'Quantity',
      value: '12',
      parent_index: 1,
      depth: 1,
    },
    { element_index: 7, role: 'Group', label: 'Products', parent_index: 1, depth: 1 },
    { element_index: 8, role: 'Text', label: 'Wheel', parent_index: 7, depth: 2 },
    {
      element_index: 9,
      role: 'DataItem',
      label: 'Attachments',
      actions: ['set_value'],
      parent_index: 1,
      depth: 1,
    },
    { element_index: 10, role: 'Button', label: 'Open', parent_index: 9, depth: 2 },
    {
      element_index: 11,
      role: 'RadioButton',
      label: 'Details',
      actions: ['select'],
      parent_index: 2,
      depth: 2,
    },
    {
      element_index: 12,
      role: 'RadioButton',
      label: 'rich draft',
      value: 'rich\ndraft',
      actions: ['select'],
      parent_index: 2,
      depth: 2,
    },
  ]
  const result = windowsAx({
    pid: at.appPid,
    window_id: at.windowId,
    snapshot_id: 's1',
    total_element_count: elements.length,
    elements,
  })

  for (const where of [
    metadata,
    { ...metadata, site: '' },
    { ...metadata, appName: 'Editor', bundleId: 'editor', site: '' },
  ]) {
    const reading = decodeDriverAx(result, at, where, 100)

    assert.ok(reading)
    assert.deepEqual(
      sightOf(reading).screen.controls.map(({ label }) => label),
      ['Quantity', 'Products', 'Wheel', 'Attachments', 'Open', 'Details'],
    )
    assert.ok(reading.nodes.some(({ label }) => label === 'rich draft'))
  }
})

test('Windows file dialogs show the fixed filename caption without showing the value', () => {
  const elements = [
    { element_index: 41, role: 'Text', label: 'File name:', automation_id: 'SaveDialogLabel' },
    {
      element_index: 42,
      role: 'ComboBox',
      label: 'File name:',
      value: 'draft.txt',
      automation_id: 'FileNameControlHost',
      actions: ['set_value'],
    },
    {
      element_index: 43,
      role: 'Edit',
      label: 'File name:',
      value: 'draft.txt',
      automation_id: '1001',
      parent_index: 42,
      depth: 1,
    },
    {
      element_index: 44,
      role: 'ComboBox',
      label: 'typed filename.txt',
      value: 'typed filename.txt',
      automation_id: 'FileNameControlHost',
      actions: ['set_value'],
    },
  ]
  const [caption, ...fields] = elements
  const openFields = fields.map((row) => ({
    ...row,
    automation_id: '1148',
  }))

  for (const raw of [
    { elements, observations: [] },
    { elements: openFields, observations: [{ ...caption, automation_id: '1090' }] },
  ]) {
    const reading = decodeDriverAx(
      windowsAx({
        ...raw,
        pid: at.appPid,
        window_id: at.windowId,
        snapshot_id: 's1',
        total_element_count: raw.elements.length,
      }),
      at,
      { ...metadata, appName: 'Notepad', bundleId: 'notepad', site: '' },
      100,
    )

    assert.ok(reading)
    assert.deepEqual(
      sightOf(reading)
        .screen.controls.filter(({ role }) => role === 'AXComboBox')
        .map(({ label }) => label),
      ['File name:', ''],
    )
  }
})
