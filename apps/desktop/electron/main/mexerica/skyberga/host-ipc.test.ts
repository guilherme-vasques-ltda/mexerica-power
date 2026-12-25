// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Verifies HUD composer text interception in main (host-ipc.ts) and zero pass-through leaks.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { HOST_IPC, isPanelVoiceUpdate } from './host-wire.ts'

test('registerPanelHost intercepts HUD text when onQuickText handles it and passes through otherwise', async () => {
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const forwarded: unknown[] = []
  let cleared = 0
  let quickEnabled = true

  mock.module('electron', {
    namedExports: {
      ipcMain: {
        handle(channel: string, fn: (...args: unknown[]) => unknown) {
          handlers.set(channel, fn)
        },
        removeHandler(channel: string) {
          handlers.delete(channel)
        },
      },
    },
  })

  const { registerPanelHost } = await import('./host-ipc.ts')
  const { createSkybergaPreloadApi } = await import('../../../preload-parts/skyberga.ts')
  const shown: unknown[] = []
  const hudFrame = {
    url: 'app://./skyberga-hud.html',
    send: (_ch: string, payload: unknown) => void shown.push(payload),
  }
  const sourceFrame = {
    url: 'app://./index.html',
    send(_ch: string, payload: unknown) {
      forwarded.push(payload)
    },
  }
  const hudContents = { mainFrame: hudFrame, isDestroyed: () => false }
  const sourceContents = { mainFrame: sourceFrame, isDestroyed: () => false }
  let generation = 1
  const cropReady = '0f8fad5b-d9cb-469f-a165-70867728950e'
  const state = {
    closed: false,
    source: { webContents: sourceContents },
    binding: { userId: 'u', deviceId: 'd', teamId: 't', conversationId: 'c' },
    hud: {
      win: { webContents: hudContents, isDestroyed: () => false },
      setFocus: () => {},
      resizeContent: () => {},
      setClickThrough: () => {},
    },
    measured: true,
  }
  const core = {
    active: () => state.binding,
    controller: {
      grant: () => ({
        sessionId: 's1',
        generation,
        userId: 'u',
        deviceId: 'd',
        conversationId: 'c',
        mode: 'act',
      }),
      snapshot: () => null,
    },
    purchase: { asked: () => {} },
    stop: () => {},
    work: { onActivity: () => () => {}, halt: () => 'stopped', onHaltChange: () => () => {} },
    crops: { ack: (id: string, accepted: boolean) => accepted && id === cropReady },
    ink: {
      subscribe: () => () => {},
      clear: async () => {
        cleared += 1
      },
    },
  }
  const trusted = (sender: unknown) =>
    sender === hudContents
      ? {
          url: hudFrame.url,
          owner: () => ({ userId: 'u', deviceId: 'd', conversationId: 'c' }),
          approvalFocused: () => false,
          permit: async () => true,
        }
      : sender === sourceContents
        ? {
            url: sourceFrame.url,
            owner: () => ({ userId: 'u', deviceId: 'd', conversationId: 'c' }),
          }
        : undefined

  let crops = 0
  const dispose = registerPanelHost(state as never, core as never, trusted as never, {
    onCropSent: () => {
      crops++
    },
    onQuickText: async (text) => {
      if (text === 'pergunta antiga') {
        await Promise.resolve()
        generation++
      }

      return quickEnabled && text === 'rola para baixo'
        ? { handled: true, ok: false, intent: 'scroll', error: 'quick_unsupported' }
        : { handled: false }
    },
  })

  try {
    const handler = handlers.get(HOST_IPC)!
    const hudEvent = { sender: hudContents, senderFrame: hudFrame }
    const preload = createSkybergaPreloadApi(
      {
        invoke: async (_channel, value) => handler(hudEvent, value),
        on: () => {},
        removeListener: () => {},
      },
      true,
    )!

    // Handled locally -> NOT forwarded to source/model.
    assert.equal(await preload.host.sendText('rola para baixo'), 'quick_unsupported')
    assert.equal(forwarded.length, 0)

    // Unhandled natural language -> forwarded to source/model unchanged.
    await handler(hudEvent, { type: 'send', text: 'explique esta página' })
    assert.equal(forwarded.length, 1)

    // The voice of the conversation: heard to the end it acts or is sent, and the rest is shown.
    const sourceEvent = { sender: sourceContents, senderFrame: sourceFrame }
    const id = cropReady
    const cropCheck = '7c9e6679-7425-40de-944b-e07fc1f90ae7'

    await handler(sourceEvent, { type: 'cropAck', id, accepted: false }, 's1')
    await handler(hudEvent, { type: 'cropAck', id, accepted: true }, 's1')
    await handler(sourceEvent, { type: 'cropAck', id: cropCheck, accepted: true }, 's1')
    assert.equal(crops, 0)
    await handler(sourceEvent, { type: 'cropAck', id, accepted: true }, 's1')
    assert.equal(crops, 1)
    assert.ok(isPanelVoiceUpdate({ type: 'notice', code: 'quick_not_repeated' }))
    const spoken = (text: string, send?: true) =>
      handler(sourceEvent, { type: 'transcript', text, ...(send ? { send } : {}) }, 's1')

    await spoken('rola para baixo', true)
    assert.deepEqual(shown, [{ type: 'notice', code: 'quick_unsupported' }])
    await spoken('resume esta página', true)
    assert.deepEqual((forwarded.pop() as { request: unknown }).request, {
      type: 'send',
      text: 'resume esta página',
    })
    await spoken('rola para baixo')
    assert.deepEqual(shown.at(-1), { type: 'transcript', text: 'rola para baixo' })
    await handler(sourceEvent, { type: 'transcript', text: 'de outra', send: true }, 's0')
    assert.equal(shown.length, 2)
    assert.equal(forwarded.length, 1)

    // Flag off -> instant phrase also forwards unchanged.
    quickEnabled = false
    await handler(hudEvent, { type: 'send', text: 'rola para baixo' })
    assert.equal(forwarded.length, 2)

    await handler(hudEvent, { type: 'send', text: 'pergunta antiga' })
    assert.equal(forwarded.length, 2)

    await handler(hudEvent, { type: 'clearInk' })
    assert.equal(cleared, 1)
    assert.equal(forwarded.length, 2)
  } finally {
    dispose()
  }
})
