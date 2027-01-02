// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'
import { inkMatchesPresentation } from '../../../../../../../packages/skyberga/src/ink-presentation.ts'

test('a mixed suggestion batch cannot put arbitrary text next to a permitted shape', () => {
  const box = { op: 'box', x: 12, y: 12, w: 60, h: 30 } as const

  assert.equal(inkMatchesPresentation([box], 'suggestion'), true)
  assert.equal(
    inkMatchesPresentation(
      [box, { op: 'text', x: 20, y: 50, text: 'Mensagem da página' }],
      'suggestion',
    ),
    false,
  )
  assert.equal(
    inkMatchesPresentation([{ ...box, label: 'Mensagem da página' }], 'suggestion'),
    false,
  )
  assert.equal(inkMatchesPresentation([{ ...box, icon: 'lock.shield' }], 'suggestion'), false)
  assert.equal(
    inkMatchesPresentation([{ op: 'text', x: 20, y: 50, text: 'reunião às 15h' }], 'written'),
    true,
  )
})
