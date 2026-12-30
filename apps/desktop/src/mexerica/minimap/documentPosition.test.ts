import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Window } from 'happy-dom'

import {
  captureDocumentPosition,
  documentPositionKey,
  getDocumentPosition,
  rememberDocumentPosition,
  restoreDocumentPosition,
} from './documentPosition.ts'

function pane(heights: number[], scrollTop: number, viewportHeight = 100) {
  const window = new Window()
  const root = window.document.createElement('div') as unknown as HTMLDivElement
  const top = 30
  const rect = (y: number, size: number) =>
    new window.DOMRect(0, y, 500, size) as unknown as DOMRect
  let start = 0

  root.scrollTop = scrollTop
  root.getBoundingClientRect = () => rect(top, viewportHeight)
  for (const height of heights) {
    const block = root.ownerDocument.createElement('p')
    const offset = start

    block.getBoundingClientRect = () => rect(top + offset - root.scrollTop, height)
    root.append(block)
    start += height
  }

  return root
}

test('restores the first visible paragraph and its offset after preceding text reflows', () => {
  const original = pane([100, 140, 240, 280], 269)
  const narrow = pane([280, 210, 310, 420], 0)
  const position = captureDocumentPosition(original, original.children)

  assert.deepEqual(position, { index: 2, offset: 29 })
  restoreDocumentPosition(narrow, narrow.children, position!)
  assert.equal(narrow.scrollTop, 519)
  assert.deepEqual(captureDocumentPosition(narrow, narrow.children), position)
})

test('keeps the paragraph in view when it becomes shorter, and skips hidden geometry', () => {
  const wider = pane([80, 50, 75, 800], 0)
  const hidden = pane([80, 50, 75, 800], 0, 0)

  restoreDocumentPosition(wider, wider.children, { index: 2, offset: 100 })
  assert.equal(wider.scrollTop, 204)
  assert.equal(captureDocumentPosition(wider, wider.children)?.index, 2)
  assert.equal(captureDocumentPosition(hidden, hidden.children), undefined)
})

test('isolates reading position by account, team, conversation, document, version and attachment text', () => {
  const args = ['owner', 'team', 'conversation', 'document', 1, 'a proposal'] as const
  const key = documentPositionKey(...args)!

  rememberDocumentPosition(key, { index: 3, offset: 8 })
  assert.deepEqual(getDocumentPosition(documentPositionKey(...args)!), { index: 3, offset: 8 })
  assert.equal(
    getDocumentPosition(
      documentPositionKey('other', 'team', 'conversation', 'document', 1, 'a proposal')!,
    ),
    undefined,
  )
  assert.equal(
    getDocumentPosition(
      documentPositionKey('owner', 'other', 'conversation', 'document', 1, 'a proposal')!,
    ),
    undefined,
  )
  assert.equal(
    getDocumentPosition(
      documentPositionKey('owner', 'team', 'other', 'document', 1, 'a proposal')!,
    ),
    undefined,
  )
  assert.equal(
    getDocumentPosition(
      documentPositionKey('owner', 'team', 'conversation', 'another', 1, 'a proposal')!,
    ),
    undefined,
  )
  assert.equal(
    getDocumentPosition(
      documentPositionKey('owner', 'team', 'conversation', 'document', 2, 'a proposal')!,
    ),
    undefined,
  )
  assert.equal(
    getDocumentPosition(
      documentPositionKey('owner', 'team', 'conversation', 'document', 1, 'updated proposal')!,
    ),
    undefined,
  )
  assert.equal(
    documentPositionKey('owner', 'team', undefined, 'document', 1, 'a proposal'),
    undefined,
  )
})

test('bounds the number of saved positions and preserves recently reopened entries', () => {
  for (let n = 0; n < 64; n++)
    rememberDocumentPosition(`cache-${String(n)}`, { index: n, offset: 0 })
  assert.ok(getDocumentPosition('cache-0'))
  rememberDocumentPosition('cache-new', { index: 4, offset: 0 })

  assert.ok(getDocumentPosition('cache-0'))
  assert.equal(getDocumentPosition('cache-1'), undefined)
  assert.ok(getDocumentPosition('cache-new'))
})
