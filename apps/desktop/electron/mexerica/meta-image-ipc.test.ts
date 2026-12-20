import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'

import { createMetaImageConnection } from '../main/mexerica/chat-images/meta-image-connection.ts'

import type { IpcMainInvokeEvent } from 'electron'

test('Meta image IPC requires the app page and team membership, and scopes the vault to the signed-in account', async (t) => {
  const key = 'LLM_000002_synthetic_image_credential'
  const values = new Map<string, string>()
  let onCatalog = (_signal?: AbortSignal | null) => {}
  const metaImages = createMetaImageConnection({
    available: () => true,
    store: {
      get: async (item) => values.get(item) ?? null,
      set: async (item, value) => {
        values.set(item, value)
      },
    },
    send: async (input, init) => {
      assert.equal(input, 'https://api.meta.ai/v1/models')
      if (!new Headers(init?.headers).has('authorization'))
        return new Response(null, { status: 403 })
      onCatalog(init?.signal)

      return Response.json({ data: [{ id: 'muse-image-2.0' }] })
    },
  })
  const app = Object.assign(new EventEmitter(), {
    getType: () => 'window',
    isDestroyed: () => false,
    mainFrame: { url: 'app://./index.html' },
  })
  const trusted = { sender: app, senderFrame: app.mainFrame } as unknown as IpcMainInvokeEvent
  const embedded = { ...trusted, senderFrame: { ...app.mainFrame } } as IpcMainInvokeEvent
  const identity = (userId: string) => ({
    api: 'https://fixture.invalid',
    userId,
    token: 'session',
  })
  let lifecycle = new AbortController()
  let account = { ...identity('first-person'), signal: lifecycle.signal }
  let invoking = trusted
  let olderMain = false
  const membership = t.mock.fn(async (_person: unknown, team: string) => {
    if (team === 'no-access') throw new Error('Forbidden')
  })

  t.mock.module('../main/local-runtime/index.ts', { namedExports: { metaImages } })
  t.mock.module('../agent/http.ts', { namedExports: { agentAccount: async () => account } })
  t.mock.module('../account-request.ts', {
    namedExports: { stillCurrent: ({ signal }: typeof account) => signal.throwIfAborted() },
  })
  t.mock.module('../project-workspaces/service.ts', {
    namedExports: {
      projectScope: ({ userId }: typeof account) => {
        if (!userId) throw new Error('Signed out')
      },
      verifyTeam: membership,
      worktreesFor: () => null,
    },
  })
  t.mock.module('../consent.ts', { namedExports: { requireMainProcessConsent: () => {} } })
  t.mock.module('../project-workspaces/store.ts', { namedExports: { object: () => ({}) } })
  t.mock.module('electron', {
    namedExports: {
      BrowserWindow: { fromWebContents: (contents: unknown) => contents === app },
      ipcRenderer: {
        invoke: async (
          channel: keyof typeof metaImageChannels,
          teamId: string,
          input?: unknown,
        ) => {
          if (olderMain) throw new Error('No registered handler')

          return metaImageChannels[channel](invoking, teamId, input)
        },
      },
    },
  })
  const { metaImageChannels } = await import('./meta-image-ipc.ts')
  const { deviceApi } = await import('../preload-parts/api-device.ts')
  const absent = { status: 'unavailable' }
  const missing = await deviceApi.imageStudioMetaRead('team')

  assert.equal(missing.status, 'missing')
  const input = {
    apiKey: key,
    payerLabel: 'Studio billing',
    revision: missing.revision,
    confirmedOwnAccount: true as const,
  }

  invoking = embedded
  assert.deepEqual(await deviceApi.imageStudioMetaRead('team'), absent)
  assert.deepEqual(await deviceApi.imageStudioMetaConnect('team', input), absent)
  assert.deepEqual(await deviceApi.imageStudioMetaRevoke('team', input), absent)
  invoking = trusted
  assert.deepEqual(await deviceApi.imageStudioMetaConnect('no-access', input), absent)
  assert.equal(membership.mock.calls.length, 2)
  assert.deepEqual(membership.mock.calls[1]?.arguments, [account, 'no-access'])
  assert.equal(values.size, 0)
  const abortedInCatalog: boolean[] = []

  onCatalog = (signal) => {
    app.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    abortedInCatalog.push(signal?.aborted === true)
  }
  assert.deepEqual(await deviceApi.imageStudioMetaConnect('team', input), absent)
  assert.deepEqual(abortedInCatalog, [true])
  assert.equal(values.size, 0)
  onCatalog = () => {}
  const ready = await deviceApi.imageStudioMetaConnect('team', input)

  assert.equal(ready.status, 'ready')
  assert.deepEqual(Object.keys(ready).sort(), ['payerLabel', 'revision', 'status'])
  assert.equal(ready.payerLabel, input.payerLabel)
  assert.equal((await deviceApi.imageStudioMetaRead('other-team')).status, 'missing')
  const first = account

  lifecycle = new AbortController()
  account = { ...identity('second-person'), signal: lifecycle.signal }
  assert.equal((await deviceApi.imageStudioMetaRead('team')).status, 'missing')
  onCatalog = (signal) => {
    lifecycle.abort()
    abortedInCatalog.push(signal?.aborted === true)
  }
  const second = await deviceApi.imageStudioMetaRead('team')

  assert.deepEqual(
    await deviceApi.imageStudioMetaConnect('team', { ...input, revision: second.revision }),
    absent,
  )
  assert.deepEqual(abortedInCatalog, [true, true])
  assert.equal(values.size, 1)
  assert.deepEqual(await deviceApi.imageStudioMetaRead('team'), absent)
  account = first
  assert.equal(
    (await deviceApi.imageStudioMetaRevoke('team', { revision: ready.revision })).status,
    'missing',
  )
  olderMain = true
  assert.deepEqual(await deviceApi.imageStudioMetaRead('team'), absent)
  assert.deepEqual(await deviceApi.imageStudioMetaConnect('team', input), absent)
  assert.deepEqual(await deviceApi.imageStudioMetaRevoke('team', input), absent)
})
