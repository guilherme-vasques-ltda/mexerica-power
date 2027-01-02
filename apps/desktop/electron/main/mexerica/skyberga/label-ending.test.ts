// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { endingOfLabel } from './label-ending.ts'

test('a file in a list does nothing by its name, and a button with that name still does', () => {
  for (const [label, ends] of [
    ['convidados.txt', 'send'],
    ['invite.pdf', 'send'],
    ['pagar.xlsx', 'send'],
    ['apagar.txt', 'delete'],
  ] as const) {
    for (const role of ['AXImage', 'AXTextField', 'AXCell', 'AXRow', 'AXStaticText'])
      assert.equal(endingOfLabel(label, role), null, role + label)
    for (const role of ['AXButton', 'AXMenuItem', ''])
      assert.equal(endingOfLabel(label, role), ends, role + label)
  }
})

test('what only looks like the name of a file keeps what it does', () => {
  for (const [label, ends] of [
    ['Enviar lista.pdf', 'send'],
    ['Delete.now', 'delete'],
    ['Apagar', 'delete'],
  ] as const)
    assert.equal(endingOfLabel(label, 'AXStaticText'), ends, label)
})
