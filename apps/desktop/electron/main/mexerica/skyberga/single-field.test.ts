// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { formPair } from './recipient.ts'
import { singleField } from './single-field.ts'

const page = (text: string, button: string, more: { role: string; label: string }[] = []) =>
  [
    { role: 'AXWebArea', label: 'Tickets' },
    { role: 'AXHeading', label: 'Tickets' },
    { role: 'AXStaticText', label: text },
    { role: 'AXTextField', label: 'what was typed' },
    { role: 'AXButton', label: button },
    ...more,
  ].map((node, index) => ({ ...node, index, depth: index ? 1 : 0, parent_index: index ? 0 : null }))

test('a field with no name is known by the text before it, whatever the browser calls the window', () => {
  const pair = formPair('What is the problem', 'Open')

  assert.ok(pair)
  for (const title of ['Tickets', 'Tickets - Profile 1 - Microsoft Edge'])
    assert.equal(singleField(page('What is the problem', 'Open'), title), pair)
})

test('a message, and a page with another heading or a list, are not such a form', () => {
  const list = [{ role: 'AXList', label: 'Messages' }]
  const open = [{ role: 'AXHeading', label: 'Bia' }]

  assert.equal(singleField(page('Write a message', 'Open'), 'Tickets'), undefined)
  assert.equal(singleField(page('Write to Bia', 'Send'), 'Tickets'), undefined)
  for (const more of [list, open])
    assert.equal(singleField(page('What is the problem', 'Open', more), 'Tickets'), undefined)
})
