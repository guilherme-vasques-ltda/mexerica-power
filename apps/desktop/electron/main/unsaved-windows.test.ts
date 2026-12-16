import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'

import { guardAppQuit, initUnsavedWindows, protectWindow } from './unsaved-windows.ts'

type ReviewMessage = ['unsaved:review' | 'unsaved:finish', number, boolean?]

function fixture(ipc: EventEmitter) {
  const mainFrame = {}
  const contents = new EventEmitter()
  const messages: ReviewMessage[] = []
  const webContents = Object.assign(contents, {
    mainFrame,
    isCrashed: () => false,
    isLoadingMainFrame: () => false,
    send: (...message: ReviewMessage) => {
      messages.push(message)
    },
  })
  let destroyed = false
  let prevented = false
  const destroy = () => {
    destroyed = true
    contents.emit('destroyed')
  }
  const win = {
    show: () => {},
    focus: () => {},
    webContents,
    isDestroyed: () => destroyed,
    close: () => {
      prevented = false
      guard({
        preventDefault: () => {
          prevented = true
        },
      } as never)
      if (!prevented) destroy()
    },
  }
  const guard = protectWindow(win as never)
  const event = { sender: webContents, senderFrame: mainFrame }

  ipc.emit('unsaved:changed', event, true)

  return {
    ...win,
    guard,
    messages,
    destroy,
    reply: (channel: ReviewMessage[0], allow: boolean) => {
      const current = messages.at(-1)

      assert.equal(current?.[0], channel)
      if (channel === 'unsaved:finish' && current?.[2]) ipc.emit('unsaved:changed', event, false)
      ipc.emit('unsaved:decision', event, current?.[1], allow)
    },
  }
}

function fakeIpc() {
  const events = new EventEmitter()

  initUnsavedWindows(Object.assign(events, { handle: () => {} }) as never)

  return events
}

test('destructive Electron close waits for approval and closes once the renderer finalizes', async () => {
  const win = fixture(fakeIpc())

  try {
    win.close()
    assert.equal(win.isDestroyed(), false)
    win.reply('unsaved:review', false)
    await setImmediate()
    win.reply('unsaved:finish', true)
    await setImmediate()
    assert.equal(win.isDestroyed(), false)

    win.close()
    win.reply('unsaved:review', true)
    await setImmediate()
    win.reply('unsaved:finish', true)
    await setImmediate()
    assert.equal(win.isDestroyed(), true)
    assert.deepEqual(
      win.messages.map(([channel]) => channel),
      ['unsaved:review', 'unsaved:finish', 'unsaved:review', 'unsaved:finish'],
    )
  } finally {
    if (!win.isDestroyed()) win.destroy()
  }
})

test('one veto cancels a multi-window quit before any renderer discards changes', async () => {
  const ipc = fakeIpc()
  const first = fixture(ipc)
  const second = fixture(ipc)
  let quits = 0

  try {
    assert.equal(
      guardAppQuit(() => quits++),
      true,
    )
    first.reply('unsaved:review', true)
    await setImmediate()
    second.reply('unsaved:review', false)
    await setImmediate()
    assert.deepEqual(first.messages.at(-1)?.slice(2), [false])
    assert.deepEqual(second.messages.at(-1)?.slice(2), [false])
    first.reply('unsaved:finish', true)
    second.reply('unsaved:finish', true)
    await setImmediate()
    assert.equal(quits, 0)
    assert.equal(
      guardAppQuit(() => quits++),
      true,
    )
    first.reply('unsaved:review', true)
    await setImmediate()
    second.reply('unsaved:review', true)
    await setImmediate()
    first.reply('unsaved:finish', true)
    second.reply('unsaved:finish', true)
    await setImmediate()
    assert.equal(quits, 1)
    assert.equal(
      guardAppQuit(() => quits++),
      false,
    )
  } finally {
    first.destroy()
    second.destroy()
  }
})

test('a close vetoed by another editor does not turn a later guarded reload into a close', async () => {
  const ipc = new EventEmitter()

  initUnsavedWindows(Object.assign(ipc, { handle: () => {} }) as never)
  const win = fixture(ipc)
  const event = { sender: win.webContents, senderFrame: win.webContents.mainFrame }
  let reloads = 0
  let closes = 0

  Object.assign(win.webContents, { reload: () => reloads++ })
  Object.assign(win, { close: () => closes++ })
  try {
    // The guide is clean, so the close goes on and a different beforeunload vetoes it.
    ipc.emit('unsaved:changed', event, false)
    win.guard({ preventDefault: () => {} } as never)
    win.webContents.emit('will-prevent-unload', { preventDefault: () => {} })
    // The guide becomes dirty and a renderer reload is vetoed by its beforeunload.
    ipc.emit('unsaved:changed', event, true)
    win.webContents.emit('will-prevent-unload', { preventDefault: () => {} })
    win.reply('unsaved:review', true)
    await setImmediate()
    win.reply('unsaved:finish', true)
    await setImmediate()
    assert.equal(reloads, 1)
    assert.equal(closes, 0)
  } finally {
    win.destroy()
  }
})
