// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { openNames, recipientOf } from './recipient.ts'
import { readWorkSteps } from './work-step.ts'

import type { AxSnapshot } from './ax-resolver.ts'

type Node = [role: string, label: string, parent?: number]
const names = (windowTitle: string, nodes: Node[] = []) =>
  openNames({
    appName: 'Messenger',
    windowTitle,
    nodes: nodes.map(([role, label, parent], index) => ({
      index,
      role,
      label,
      parent_index: parent ?? null,
    })),
  } as unknown as AxSnapshot)

test('the title says who is open, whole and never by a part of a name', () => {
  assert.ok(names('Ana').includes('ana'))
  assert.ok(names('(2) Ana | Messenger').includes('ana'))
  assert.ok(names('Ana (DM) - Team - Messenger').includes('ana'))
  for (const title of ['Ana Paula', 'Ana, Bia', 'Ana & Bia', 'Mariana - Messenger', 'Messenger'])
    assert.ok(!names(title).includes('ana'), title)
  assert.ok(!names('Bia - Messenger').includes('messenger'))
})

test('only the heading right above the message counts, not a list or what a message says', () => {
  const field: Node = ['AXTextArea', 'Message']

  assert.ok(names('Messenger', [['AXHeading', 'Ana'], field]).includes('ana'))
  assert.ok(
    !names('Messenger', [['AXHeading', 'Ana'], ['AXHeading', 'Bia'], field]).includes('ana'),
  )
  assert.ok(!names('Messenger', [['AXRow', ''], ['AXHeading', 'Ana', 0], field]).includes('ana'))
  assert.ok(!names('Messenger', [['AXStaticText', 'Ana'], field]).includes('ana'))
  assert.ok(!names('Messenger', [field, ['AXHeading', 'Ana']]).includes('ana'))
})

test('a message has to say who it is for, and a form does not', () => {
  const text = (label: string, value: string, role = 'AXTextField') => ({
    action: 'type',
    role,
    label,
    text: value,
  })
  const send = (extra: object) => ({ action: 'click', role: 'AXButton', label: 'Send', ...extra })
  const first = (...steps: object[]) => recipientOf(readWorkSteps(steps)!, 0, false)

  assert.deepEqual(first(text('Message', 'Hi'), send({ what: 'message', to: '@Ana' })), {
    name: 'ana',
  })
  assert.deepEqual(first(text('Message', 'Hi'), send({})), { name: null })
  assert.equal(first(text('Name', 'Ana'), send({ what: 'form' })), null)
  assert.equal(first(text('Message', 'Hi')), null)
  assert.equal(first(send({ label: 'Reply' })), null)
  assert.deepEqual(first(send({ ends: 'send' })), { name: null })
  assert.deepEqual(recipientOf(readWorkSteps([send({})])!, 0, true), { name: null })
  const mail = send({ what: 'message', to: 'ana@lab.test' })

  assert.equal(first(text('To', 'ana@lab.test'), text('Body', 'Hi', 'AXTextArea'), mail), null)
  assert.deepEqual(first(text('Body', 'ana@lab.test', 'AXTextArea'), mail), {
    name: 'ana@lab.test',
  })
  assert.deepEqual(first(text('Message', 'Hi', 'AXTextArea'), { action: 'keys', keys: 'return' }), {
    name: null,
  })
})
