import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mock, test } from 'node:test'

import type { IpcMainInvokeEvent } from 'electron'

const dialogOptions: unknown[] = []
const actions: unknown[] = []
const gone: unknown[] = []
let subscriber: ((event: unknown) => void) | undefined
let detached = 0

mock.module('electron', {
  namedExports: {
    BrowserWindow: { fromWebContents: (contents: { window: unknown }) => contents.window },
    dialog: {
      showMessageBox: (_window: unknown, options: unknown) => {
        dialogOptions.push(options)

        return Promise.resolve({ response: 0 })
      },
    },
  },
})
mock.module('../local-diagnostics/service.ts', {
  namedExports: {
    localDiagnostics: {
      state: (owner: unknown) => owner,
      listPorts: (owner: unknown, fresh: boolean) => [owner, fresh],
      subscribe: (_owner: unknown, send: typeof subscriber) => {
        subscriber = send

        return () => {
          detached++
          subscriber = undefined
        }
      },
      pageGone: (owner: unknown) => {
        gone.push(owner)
      },
      action: (
        owner: unknown,
        request: unknown,
        signal: AbortSignal,
        confirm: (details: unknown) => Promise<boolean>,
      ) => {
        actions.push({ owner, request, signal })

        return confirm({ name: 'node', pid: 43218, port: 3000, wholeExecution: false })
      },
    },
  },
})

const { localDiagnosticsChannels: channels } = await import('./channels-local-diagnostics.ts')
const { disposeDiagnosticPages } = await import('./local-diagnostics-page.ts')

function renderer(url = process.env.VITE_DEV_SERVER_URL || 'app://./index.html') {
  const sent: unknown[] = []
  const sender = Object.assign(new EventEmitter(), {
    window: { isDestroyed: () => false },
    mainFrame: { url },
    getType: () => 'window',
    isDestroyed: () => false,
    send: (...args: unknown[]) => sent.push(args),
  })
  const event = { sender, senderFrame: sender.mainFrame } as unknown as IpcMainInvokeEvent

  return { sender, event, sent }
}

test('IPC rejects an untrusted origin, another app path, iframe and a non-window sender', () => {
  const trusted = renderer()
  const action = channels['local-diagnostics:action']

  assert.throws(() => action(renderer('https://example.invalid').event, {}), /Only the desktop/)
  assert.throws(() => action(renderer('app://./other.html').event, {}), /Only the desktop/)
  assert.throws(
    () =>
      action(
        { ...trusted.event, senderFrame: { ...trusted.event.senderFrame } } as IpcMainInvokeEvent,
        {},
      ),
    /Only the desktop/,
  )
  const orphan = renderer()

  Reflect.set(orphan.sender, 'window', null)
  assert.throws(() => action(orphan.event, {}), /Only the desktop/)
  assert.deepEqual(actions, [])
})

test('payloads with PIDs or arbitrary signals are rejected and the native default is Cancel', async (t) => {
  t.after(disposeDiagnosticPages)
  const a = renderer()
  const b = renderer()
  const action = channels['local-diagnostics:action']
  const processId = randomUUID()

  assert.deepEqual(action(a.event, { processId, pid: 43218, action: 'terminate' }), {
    ok: false,
    reason: 'failed',
  })
  assert.deepEqual(action(a.event, { processId, action: 'SIGCONT' }), {
    ok: false,
    reason: 'failed',
  })
  assert.equal(await action(a.event, { processId, action: 'terminate' }), false)
  assert.equal(dialogOptions.length, 1)
  assert.match(String((dialogOptions[0] as { detail: string }).detail), /node.*43218.*3000/)
  assert.equal((dialogOptions[0] as { defaultId: number }).defaultId, 0)
  assert.notEqual(
    channels['local-diagnostics:get-state'](a.event),
    channels['local-diagnostics:get-state'](b.event),
  )
})

test('subscribe is idempotent and reload or explicit unsubscribe tears down the subscription', (t) => {
  t.after(disposeDiagnosticPages)
  const { sender, event, sent } = renderer()
  const old = channels['local-diagnostics:get-state'](event)
  const before = detached

  channels['local-diagnostics:subscribe'](event)
  channels['local-diagnostics:subscribe'](event)
  subscriber?.({ revision: 3 })
  assert.deepEqual(sent, [['local-diagnostics:event', { revision: 3 }]])
  channels['local-diagnostics:unsubscribe'](event)
  assert.equal(detached, before + 1)
  channels['local-diagnostics:subscribe'](event)
  sender.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  assert.equal(detached, before + 2)
  assert.equal(sender.listenerCount('destroyed'), 0)
  assert.ok(gone.includes(old))
  assert.notEqual(channels['local-diagnostics:get-state'](event), old)
})

test('renderer crash aborts its in-flight action', async (t) => {
  t.after(disposeDiagnosticPages)
  const { sender, event } = renderer()
  const result = channels['local-diagnostics:action'](event, {
    processId: randomUUID(),
    action: 'terminate',
  })

  sender.emit('render-process-gone')
  assert.equal((actions.at(-1) as { signal: AbortSignal }).signal.aborted, true)
  await result
})
