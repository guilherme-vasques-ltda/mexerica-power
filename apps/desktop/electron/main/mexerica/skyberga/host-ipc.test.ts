// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Verifies HUD composer text interception in main (host-ipc.ts) and zero pass-through leaks.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { HOST_IPC } from './host-wire.ts'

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
  const hudFrame = { url: 'app://./skyberga-hud.html' }
  const sourceFrame = {
    url: 'app://./index.html',
    send(_ch: string, payload: unknown) {
      forwarded.push(payload)
    },
  }
  const hudContents = { mainFrame: hudFrame, isDestroyed: () => false }
  const sourceContents = { mainFrame: sourceFrame, isDestroyed: () => false }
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
        generation: 1,
        userId: 'u',
        deviceId: 'd',
        conversationId: 'c',
        mode: 'act',
      }),
      snapshot: () => null,
    },
    stop: () => {},
    crops: { ack: () => {} },
  }
  const trusted = (sender: unknown) =>
    sender === hudContents
      ? {
          url: hudFrame.url,
          owner: () => ({ userId: 'u', deviceId: 'd', conversationId: 'c' }),
          approvalFocused: () => false,
          permit: async () => true,
        }
      : undefined

  const dispose = registerPanelHost(state as never, core as never, trusted as never, {
    onClearInk: () => {
      cleared += 1
    },
    onQuickText: (text) => quickEnabled && text === 'rola para baixo',
  })

  try {
    const handler = handlers.get(HOST_IPC)!
    const hudEvent = { sender: hudContents, senderFrame: hudFrame }

    // Handled locally -> NOT forwarded to source/model.
    await handler(hudEvent, { type: 'send', text: 'rola para baixo' })
    assert.equal(forwarded.length, 0)

    // Unhandled natural language -> forwarded to source/model unchanged.
    await handler(hudEvent, { type: 'send', text: 'explique esta página' })
    assert.equal(forwarded.length, 1)

    // Flag off -> instant phrase also forwards unchanged.
    quickEnabled = false
    await handler(hudEvent, { type: 'send', text: 'rola para baixo' })
    assert.equal(forwarded.length, 2)

    // clearInk calls onClearInk hook without forwarding to source.
    await handler(hudEvent, { type: 'clearInk' })
    assert.equal(cleared, 1)
    assert.equal(forwarded.length, 2)
  } finally {
    dispose()
  }
})
