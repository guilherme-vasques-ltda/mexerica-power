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

  const { panelSender, registerPanelHost } = await import('./host-ipc.ts')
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
  const asked: unknown[] = []
  const focused: string[] = []
  const state = {
    closed: false,
    source: { webContents: sourceContents },
    binding: { userId: 'u', deviceId: 'd', teamId: 't', conversationId: 'c' },
    hud: {
      win: { webContents: hudContents, isDestroyed: () => false, isFocused: () => false },
      setFocus: (focus: string) => void focused.push(focus),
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
    hold: {
      answer: () => null,
      hear: () => null,
      current: () => null,
      inView: () => null,
      onUnconfirmed: () => () => {},
    },
    stop: () => {},
    work: { onActivity: () => () => {}, halt: () => 'stopped', onHaltChange: () => () => {} },
    chat: { ask: (place: unknown, text: string) => void asked.push([place, text]) },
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

  const dispose = registerPanelHost(state as never, core as never, trusted as never, {
    pointing: {
      help: () => ({ problem: null, lesson: false }),
      ask: (act) => {
        focused.push(act)

        return null
      },
    },
    onQuickText: async (text) => {
      if (text === 'pergunta antiga') {
        await Promise.resolve()
        generation++
      }

      if (text === 'desfaz')
        return { handled: true, ok: true, intent: 'history', notice: 'quick_undone' }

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
    // Done, and with something to say about it.
    assert.equal(await preload.host.sendText('desfaz'), 'quick_undone')
    assert.deepEqual(asked, [])

    // Anything else goes to Skyberga's own conversation, unchanged, and to no window.
    await handler(hudEvent, { type: 'send', text: 'explique esta página' })
    assert.deepEqual(asked, [[state.binding, 'explique esta página']])

    // A click on the box asks for the keyboard, and only Windows gives it back before the steps start.
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')!

    try {
      for (const value of ['darwin', 'win32']) {
        Object.defineProperty(process, 'platform', { ...platform, value })
        await handler(hudEvent, { type: 'takeFocus' })
        assert.deepEqual(focused.splice(0), ['composer'])
        await handler(hudEvent, { type: 'send', text: 'escreva uma nota' })
        asked.pop()
        assert.deepEqual(focused, value === 'win32' ? ['passive'] : [])
        focused.length = 0
        await handler(hudEvent, { type: 'point', act: 'start' })
        assert.deepEqual(focused, value === 'win32' ? ['passive', 'start'] : ['start'])
        focused.length = 0
      }
    } finally {
      Object.defineProperty(process, 'platform', platform)
    }

    // The voice of the conversation: heard to the end it acts or is sent, and the rest is shown.
    const sourceEvent = { sender: sourceContents, senderFrame: sourceFrame }

    assert.ok(isPanelVoiceUpdate({ type: 'notice', code: 'quick_not_repeated' }))
    const spoken = (text: string, send?: true) =>
      handler(sourceEvent, { type: 'transcript', text, ...(send ? { send } : {}) }, 's1')

    await spoken('rola para baixo', true)
    assert.deepEqual(shown, [{ type: 'notice', code: 'quick_unsupported' }])
    await spoken('resume esta página', true)
    assert.deepEqual(asked.pop(), [state.binding, 'resume esta página'])
    await spoken('rola para baixo')
    assert.deepEqual(shown.at(-1), { type: 'transcript', text: 'rola para baixo' })
    await handler(sourceEvent, { type: 'transcript', text: 'de outra', send: true }, 's0')
    assert.equal(shown.length, 2)
    assert.equal(asked.length, 1)

    // Flag off -> an instant phrase is asked like any other.
    quickEnabled = false
    await handler(hudEvent, { type: 'send', text: 'rola para baixo' })
    assert.equal(asked.length, 2)

    await handler(hudEvent, { type: 'send', text: 'pergunta antiga' })
    assert.equal(asked.length, 2)

    // Voice and Live send by the same way, only for the session that heard it.
    const send = panelSender(core as never)
    const grant = core.controller.grant()

    assert.equal(send(grant as never, 'abre a Calculadora'), true)
    assert.equal(send({ ...grant, sessionId: 's0' } as never, 'de outra'), false)
    assert.deepEqual(asked.slice(2), [[state.binding, 'abre a Calculadora']])

    await handler(hudEvent, { type: 'clearInk' })
    assert.equal(cleared, 1)
    assert.deepEqual(forwarded, [], 'no window of the app hears what was asked')
  } finally {
    dispose()
  }
})
