import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mock, test } from 'node:test'

import type { IpcMainInvokeEvent } from 'electron'

const api = {
  providers: mock.fn(() => ['local']),
  cancel: mock.fn((_window: number, _request: string) => true),
  analyze: mock.fn(async (_window: number, _input: unknown) => ({
    ok: false,
    reason: 'cancelled',
  })),
}
const sender = Object.assign(new EventEmitter(), {
  getType: () => 'window',
  id: 21,
  mainFrame: { url: 'app://./index.html' },
})

mock.module('electron', {
  namedExports: { BrowserWindow: { fromWebContents: (contents: unknown) => contents === sender } },
})
mock.module('../main/local-runtime/index.ts', { namedExports: { vision: api } })

const { visionChannels: channels } = await import('./vision.ts')
const event = { sender, senderFrame: sender.mainFrame } as unknown as IpcMainInvokeEvent

test('only the desktop main frame can request a provider, analysis or cancellation', async () => {
  const subframe = { ...event, senderFrame: { url: sender.mainFrame.url } }
  const guest = { ...event, sender: { ...sender } }

  for (const blocked of [subframe, guest] as unknown as IpcMainInvokeEvent[]) {
    assert.deepEqual(channels['mexerica:visionProviders'](blocked), [])
    assert.deepEqual(await channels['mexerica:visionAnalyze'](blocked, {}), {
      ok: false,
      reason: 'unavailable',
    })
    channels['mexerica:visionCancel'](blocked, 'example')
  }
  sender.mainFrame.url = 'https://other.example.test/index.html'
  assert.deepEqual(channels['mexerica:visionProviders'](event), [])
  assert.equal(api.providers.mock.callCount(), 0)
  assert.equal(api.analyze.mock.callCount(), 0)
  assert.equal(api.cancel.mock.callCount(), 0)
})

test('the requesting window owns the analysis and closing it cancels only that request', async () => {
  sender.mainFrame.url = process.env.VITE_DEV_SERVER_URL ?? 'app://./index.html'
  const input = { requestId: 'example' }

  assert.deepEqual(channels['mexerica:visionProviders'](event), ['local'])
  const pending = channels['mexerica:visionAnalyze'](event, input)

  sender.emit('destroyed')
  await pending
  assert.deepEqual(api.analyze.mock.calls[0].arguments, [sender.id, input])
  assert.deepEqual(api.cancel.mock.calls[0].arguments, [sender.id, input.requestId])
  assert.deepEqual(sender.eventNames(), [])
})
