// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A date or a time of a page or of an app is one field, whatever it has inside.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { describeSensitiveAction } from './action-description.ts'
import { fitsDate } from './named-alike.ts'
import { expectedDraft, textFingerprint } from './step-draft.ts'
import { windowView } from './window-view.ts'
import { readWorkSteps } from './work-step.ts'

import type { AxSnapshot } from './ax-resolver.ts'

const node = (index: number, role: string, label: string, parent_index = 0) => ({
  index,
  parent_index,
  depth: parent_index + 1,
  role,
  label,
  title: label,
  frame: { x: 10, y: index * 30, width: 80, height: 20 },
})
const page = (nodes: AxSnapshot['nodes']): AxSnapshot => ({
  snapshot_id: 'window',
  pid: 40,
  window_id: 400,
  frontmost: true,
  observedAt: 0,
  surfaceIdentity: 'page/400',
  windowFrame: { x: 0, y: 0, width: 500, height: 500 },
  displayId: '1',
  scale: 1,
  windowTitle: 'Agendar',
  appName: 'Safari',
  nodes,
})

for (const role of ['AXDateTimeArea', 'AXDateField', 'AXTimeField']) {
  const snapshot = page([
    node(1, role, 'Dia'),
    node(2, 'AXIncrementor', 'mês', 1),
    node(3, 'AXPopUpButton', 'Mostrar seletor', 1),
    node(4, 'AXButton', 'Agendar'),
  ])

  test(`${role} is shown whole, without its parts, and with no name too`, () => {
    const shown = (snap: AxSnapshot) =>
      windowView(snap).controls.map((one) => [one.role, one.label])

    assert.deepEqual(shown(snapshot), [
      [role, 'Dia'],
      ['AXButton', 'Agendar'],
    ])
    assert.deepEqual(shown(page([node(1, role, '')])), [[role, '']])
  })

  test(`${role} takes a text and is read back before its form goes`, () => {
    const [step] = readWorkSteps([{ action: 'type', role, label: 'Dia', text: '2027-02-18' }])!

    assert.ok(describeSensitiveAction({ role, characters: 10, multiline: false }))
    assert.equal(expectedDraft(snapshot, step!)?.text, textFingerprint('2027-02-18'))
  })
}

test('a stepper on its own still takes no text', () => {
  const effect = { role: 'AXIncrementor', characters: 2, multiline: false }

  assert.equal(describeSensitiveAction(effect), undefined)
})

test('a date is typed in one form only, which no country reads another way', () => {
  const fits = (text: string, role = 'AXDateField') =>
    fitsDate(role, { action: 'type_text', args: { text } })

  for (const text of ['2027-02-18', '15:45', '2027-02-18 15:45']) assert.ok(fits(text), text)
  for (const text of ['18/02/2027', '02/03/27', '2027-2-18', '3 pm', '2027-02-18T15:45', ''])
    assert.ok(!fits(text), text)
  assert.ok(fits('18/02/2027', 'AXTextField'))
  assert.ok(fitsDate('AXDateField', { action: 'click', args: { button: 'left' } }))
})
