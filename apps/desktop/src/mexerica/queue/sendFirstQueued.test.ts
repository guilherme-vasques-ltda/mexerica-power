import assert from 'node:assert/strict'
import test from 'node:test'

import {
  firstSteerableQueuedId,
  isSteerFirstQueuedShortcut,
  trySendFirstQueued,
} from './sendFirstQueued.ts'

test('firstSteerableQueuedId returns the first eligible queued message', () => {
  const items = [
    { id: 'preview-only' },
    { id: 'already-steering', steering: true },
    { id: 'failed-item', failed: 'boom' },
    { id: 'waiting-computer', computerWait: {} },
    { id: 'ready-one' },
    { id: 'ready-two' },
  ]
  const heldInFull = (id: string) => id !== 'preview-only'

  assert.equal(firstSteerableQueuedId(items, true, heldInFull), 'ready-one')
  assert.equal(firstSteerableQueuedId(items, false, heldInFull), undefined)
  assert.equal(firstSteerableQueuedId([{ id: 'preview-only' }], true, heldInFull), undefined)
  assert.equal(firstSteerableQueuedId([], true, heldInFull), undefined)
})

test('isSteerFirstQueuedShortcut uses platform modifier and requires an empty composer', () => {
  const macReady = {
    isMac: true,
    isEmpty: true,
    hasFiles: false,
    readOnly: false,
    composing: false,
  }
  const winReady = { ...macReady, isMac: false }
  const cmdEnter = { key: 'Enter', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false }
  const ctrlEnter = { key: 'Enter', metaKey: false, ctrlKey: true, shiftKey: false, altKey: false }

  assert.equal(isSteerFirstQueuedShortcut(cmdEnter, macReady), true)
  assert.equal(isSteerFirstQueuedShortcut(ctrlEnter, macReady), false)
  assert.equal(isSteerFirstQueuedShortcut({ ...cmdEnter, ctrlKey: true }, macReady), false)
  assert.equal(isSteerFirstQueuedShortcut(ctrlEnter, winReady), true)
  assert.equal(isSteerFirstQueuedShortcut(cmdEnter, winReady), false)
  assert.equal(isSteerFirstQueuedShortcut({ ...ctrlEnter, metaKey: true }, winReady), false)
  assert.equal(isSteerFirstQueuedShortcut({ ...cmdEnter, shiftKey: true }, macReady), false)
  assert.equal(isSteerFirstQueuedShortcut({ ...cmdEnter, altKey: true }, macReady), false)
  assert.equal(isSteerFirstQueuedShortcut({ ...cmdEnter, key: 'a' }, macReady), false)
  assert.equal(isSteerFirstQueuedShortcut(cmdEnter, { ...macReady, isEmpty: false }), false)
  assert.equal(isSteerFirstQueuedShortcut(cmdEnter, { ...macReady, hasFiles: true }), false)
  assert.equal(isSteerFirstQueuedShortcut(cmdEnter, { ...macReady, readOnly: true }), false)
  assert.equal(isSteerFirstQueuedShortcut(cmdEnter, { ...macReady, composing: true }), false)
})

test('trySendFirstQueued prevents default and calls the handler only when eligible', () => {
  const ctx = { isMac: true, isEmpty: true, hasFiles: false, readOnly: false, composing: false }
  let prevented = 0
  let sent = 0
  const event = {
    key: 'Enter',
    metaKey: true,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    preventDefault: () => {
      prevented += 1
    },
  }

  assert.equal(trySendFirstQueued(event, ctx, undefined), false)
  assert.equal(prevented, 0)
  assert.equal(
    trySendFirstQueued(event, ctx, () => {
      sent += 1
    }),
    true,
  )
  assert.equal(prevented, 1)
  assert.equal(sent, 1)
})
