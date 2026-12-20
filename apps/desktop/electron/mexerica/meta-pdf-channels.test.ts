import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mock, test } from 'node:test'

import type { IpcMainInvokeEvent } from 'electron'

test('the bridge admits only the current main window and team, and a key never grants PDF access', async (t) => {
  const teamId = 'a'.repeat(24)
  const wrongTeam = 'b'.repeat(24)
  const owner = new EventEmitter()
  const frame = {}
  const event = {
    sender: Object.assign(owner, { isDestroyed: () => false, mainFrame: frame }),
    senderFrame: frame,
  } as unknown as IpcMainInvokeEvent
  const saved = new Map<string, string>()
  const signedIn = new AbortController()
  const confirmed = { test: false }
  const secret = 'fake-documents-key-for-tests'
  const memberships: string[] = []
  const provider = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Provider network forbidden in IPC test')
  })
  const modules = [
    mock.module('../account-request.ts', {
      namedExports: {
        stillCurrent: (account: { signal: AbortSignal }) => account.signal.throwIfAborted(),
      },
    }),
    mock.module('./app-window.ts', {
      namedExports: { engineWindow: (e: IpcMainInvokeEvent) => e.senderFrame === frame },
    }),
    mock.module('../agent/http.ts', {
      namedExports: {
        agentAccount: async () => ({
          api: 'https://example.invalid',
          userId: 'reader',
          signal: signedIn.signal,
          epoch: 1,
        }),
        callJson: async (_method: string, route: string) => {
          memberships.push(route)

          return route.endsWith(teamId) ? { id: teamId, role: 'VIEWER' } : null
        },
      },
    }),
    mock.module('../auth/token-store.ts', {
      namedExports: {
        secureStorageEnabled: () => true,
        keychainFor: () => ({
          get: async (id: string) => saved.get(id) ?? null,
          set: async (id: string, value: string) => void saved.set(id, value),
          delete: async (id: string) => void saved.delete(id),
        }),
      },
    }),
    mock.module('./meta-pdf-dialogs.ts', {
      namedExports: {
        confirmMetaPdfConnection: async () => true,
        confirmMetaPdfTest: async () => confirmed.test,
        confirmMetaPdfSend: async () => false,
      },
    }),
    mock.module('./meta-pdf-local.ts', {
      namedExports: {
        pickMetaPdf: async () => {
          assert.fail('unexpected file picker with an untested connection')
        },
      },
    }),
  ]

  t.after(() => modules.forEach((module) => module.restore()))
  const { metaPdfChannels: ipc } = await import('./meta-pdf-channels.ts')
  const input = { teamId, key: secret, payerLabel: 'Sample payer' }

  assert.equal(
    (await ipc['mexerica:metaPdfConnect']({ ...event, senderFrame: null }, input)).ok,
    false,
  )
  assert.equal(memberships.length, 0)
  assert.equal(
    (await ipc['mexerica:metaPdfConnect'](event, { ...input, teamId: wrongTeam })).ok,
    false,
  )
  assert.equal(saved.size, 0)
  const registered = await ipc['mexerica:metaPdfConnect'](event, input)

  assert.ok(registered.ok)
  assert.equal(JSON.stringify(registered).includes(secret), false)
  assert.equal((await ipc['mexerica:metaPdfConnection'](event, teamId)).status, 'configured')
  assert.equal(await ipc['mexerica:metaPdfAvailable'](event, teamId), null)
  assert.deepEqual(await ipc['mexerica:metaPdfPreview'](event, { teamId, question: 'Read it' }), {
    ok: false,
    issue: 'unavailable',
  })
  assert.deepEqual(await ipc['mexerica:metaPdfTest'](event, teamId), {
    ok: false,
    issue: 'consent_required',
  })
  assert.equal(provider.mock.callCount(), 0)
  confirmed.test = true
  assert.deepEqual(await ipc['mexerica:metaPdfTest'](event, teamId), {
    ok: false,
    issue: 'delivery_unknown',
  })
  assert.equal(provider.mock.callCount(), 1)
  assert.equal(await ipc['mexerica:metaPdfAvailable'](event, teamId), null)
})
