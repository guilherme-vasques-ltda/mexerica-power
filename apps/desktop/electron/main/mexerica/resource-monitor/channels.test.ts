import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mock, test } from 'node:test'

import { resourceMonitor } from './registry.ts'

import type { IpcMainInvokeEvent, MessageBoxOptions } from 'electron'

const team = 'aaaaaaaaaaaaaaaaaaaaaaaa'
let dialog = (_options: MessageBoxOptions) => Promise.resolve({ response: 0 })
let offer: object = { botResourceMonitor: 1 }
const account = new AbortController()

mock.module('electron', {
  namedExports: {
    BrowserWindow: { fromWebContents: (contents: { window: unknown }) => contents.window },
    dialog: { showMessageBox: (_window: unknown, options: MessageBoxOptions) => dialog(options) },
  },
})
mock.module('../../../agent/http.ts', {
  namedExports: {
    agentAccount: () => Promise.resolve({ signal: account.signal }),
    callJson: () => Promise.resolve(offer),
  },
})
mock.module('../../local-runtime/index.ts', { namedExports: { embeddedEngine: {} } })

const { resourceMonitorChannels: channels } = await import('./channels.ts')

function renderer(url = process.env.VITE_DEV_SERVER_URL || 'app://./index.html') {
  const sender = Object.assign(new EventEmitter(), {
    window: { isFocused: () => true, isDestroyed: () => false },
    getType: () => 'window',
    mainFrame: { url },
  })
  const event = { sender, senderFrame: sender.mainFrame } as unknown as IpcMainInvokeEvent

  return { sender, event }
}

test('rejects other pages, frames, numeric targets and unknown actions', async () => {
  const act = channels['resource-monitor:act']
  const { event } = renderer()

  await assert.rejects(act(renderer('data:text/html,').event, team, 'end', []), /Only the desktop/)
  await assert.rejects(
    act({ ...event, senderFrame: { ...event.senderFrame } } as IpcMainInvokeEvent, team, 'end', []),
    /Only the desktop/,
  )
  assert.equal(await act(event, team, 'end', [123]), 'unavailable')
  assert.equal(await act(event, team, 'end', ['123']), 'unavailable')
  assert.equal(await act(event, team, 'SIGKILL', []), 'unavailable')
})

test('refuses older servers, defaults to Cancel, and ignores approval after a reload', async (t) => {
  const { event, sender } = renderer()
  let ended = 0
  const release = resourceMonitor.register({ account: account.signal, team }, 'example', {
    sample: async () => ({ cpu: 4, memory: 100 }),
    stop: () => true,
    end: () => {
      ended++

      return true
    },
  })

  t.after(release)
  offer = {}
  assert.equal(await channels['resource-monitor:available'](event), false)
  assert.equal(await channels['resource-monitor:list'](event, team), null)
  offer = { botResourceMonitor: 1 }
  assert.equal(await channels['resource-monitor:available'](event), true)
  const [{ id }] = (await channels['resource-monitor:list'](event, team)) ?? []
  const act = () => channels['resource-monitor:act'](event, team, 'end', [id])

  dialog = (options) => {
    assert.equal(options.defaultId, 0)
    assert.equal(options.cancelId, 0)

    return Promise.resolve({ response: 0 })
  }
  assert.equal(await act(), 'cancelled')
  dialog = (options) => {
    sender.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    assert.equal(options.signal?.aborted, true)

    return Promise.resolve({ response: 1 })
  }
  assert.equal(await act(), 'cancelled')
  assert.equal(ended, 0)
  dialog = () => Promise.resolve({ response: 1 })
  assert.deepEqual(await act(), { done: 1, failed: 0 })
  assert.equal(ended, 1)
})
