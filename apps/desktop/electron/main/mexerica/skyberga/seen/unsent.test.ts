import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createUnsent } from './unsent.ts'

const window = (windowId: number, appPid = 7) => ({ windowId, appPid, identity: 'window' })

test('text left in one tab does not hold the pages of the others', () => {
  const unsent = createUnsent()

  assert.equal(unsent.any(), false)
  assert.equal(unsent.in(null), false)
  unsent.typed(window(1), '1:0/helper:4:9')
  assert.equal(unsent.any(), true)
  assert.equal(unsent.in({ window: window(1), tab: '1:0/helper:4:9' }), true)
  assert.equal(unsent.in({ window: window(1), tab: '1:0/helper:4:10' }), true, 'same tab')
  assert.equal(unsent.in({ window: window(1), tab: '1:0/helper:5:11' }), false)
  assert.equal(unsent.in({ window: window(2), tab: '1:0/helper:4:9' }), false)
  assert.equal(unsent.in({ window: window(1, 8), tab: undefined }), false)
  unsent.clear()
  assert.equal(unsent.in({ window: window(1), tab: '1:0/helper:4:9' }), false)
})

test('in doubt about where the text is, every page is held', () => {
  const unsent = createUnsent()

  unsent.typed(window(1), '1:0/helper:4:9')
  assert.equal(unsent.in(null), true)
  assert.equal(unsent.in({ window: window(1), tab: undefined }), true)
  assert.equal(unsent.in({ window: window(1), tab: '1:0/other:5:11' }), true, 'another helper')
  unsent.clear()
  unsent.typed(undefined, undefined)
  assert.equal(unsent.in({ window: window(3), tab: '1:0/helper:5:11' }), true)
})

test('a page of another site has none of the text, also when the tabs cannot be compared', () => {
  const unsent = createUnsent()
  const at = (site: string | null) => ({ ...window(1), site })

  unsent.typed(at('https://a.test'), '1:0/helper:4:9')
  assert.equal(unsent.in({ window: at('https://b.test'), tab: '1:0/other:5:11' }), false)
  assert.equal(unsent.in({ window: at('https://a.test'), tab: '1:0/other:5:11' }), true)
  assert.equal(unsent.in({ window: at(null), tab: undefined }), true)
})
