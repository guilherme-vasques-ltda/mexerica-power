import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createGoogleAccess } from '../main/mexerica/google-access.ts'

import type { IpcMainInvokeEvent } from 'electron'

const activePage = () => true

test('the preload and IPC keep Google declarations tied to the signed-in person and requested team', async (t) => {
  const entries = new Map<string, string>()
  const googleAccess = createGoogleAccess({
    store: {
      get: async (key) => entries.get(key) ?? null,
      set: async (key, value) => {
        entries.set(key, value)
      },
      delete: async (key) => entries.delete(key),
    },
    currentConnection: async () => ({ deviceScope: 'fixture-device', connectionRevision: '1' }),
  })
  const expectedEvent = {} as IpcMainInvokeEvent
  const contents = {}
  let event = expectedEvent
  let person = 'person'
  let releases = 0

  t.mock.module('../main/local-runtime/index.ts', { namedExports: { googleAccess } })
  t.mock.module('../main/local-ipc-owner.ts', { namedExports: { owner: () => contents } })
  t.mock.module('../page-owner.ts', {
    namedExports: {
      onPageGone: () => () => {
        releases++
      },
    },
  })
  t.mock.module('./app-window.ts', {
    namedExports: { engineWindow: (request: object) => request === expectedEvent },
  })
  t.mock.module('../main/project-workspace-ipc.ts', {
    namedExports: {
      async ipcContext(_event: unknown, team: string) {
        assert.notEqual(team, 'forbidden-team')

        return { account: { api: 'fixture-api', userId: person }, guard: activePage }
      },
    },
  })
  const piCalls: unknown[] = []

  t.mock.module('./pi-connections.ts', {
    namedExports: {
      changePiGoogleAccess: async (
        _event: unknown,
        action: string,
        { teamId }: { teamId: string },
        id: string,
      ) => {
        piCalls.push([action, teamId, id])

        return { status: 'missing' }
      },
    },
  })
  const { googleAccessChannels } = await import('./google-access-ipc.ts')

  t.mock.module('electron', {
    namedExports: {
      ipcRenderer: {
        invoke: (
          channel: keyof typeof googleAccessChannels,
          team: string,
          connection: string,
          input?: unknown,
        ) => googleAccessChannels[channel](event, team, connection, input),
      },
    },
  })
  const { enginePreload } = await import('./engine-preload.ts')
  const connectionId = 'engine-11111111-1111-1111-1111-111111111111'
  const missing = await enginePreload.googleAccessRead('one', connectionId)

  assert.ok(missing.revision)
  const declared = await enginePreload.googleAccessDeclare('one', connectionId, {
    revision: missing.revision,
    termsVersion: missing.termsVersion,
    projectId: 'fixture-project',
    countryCode: 'BR',
    professional: true,
    adult: true,
    regionEligible: true,
    billingActive: true,
  })

  assert.equal(declared.privateAllowed, true)
  assert.equal((await enginePreload.googleAccessRead('two', connectionId)).privateAllowed, false)
  await assert.rejects(enginePreload.googleAccessRead('forbidden-team', connectionId))
  person = 'different-person'
  assert.equal((await enginePreload.googleAccessRead('one', connectionId)).privateAllowed, false)
  person = 'person'
  assert.ok(declared.revision)
  const revoked = await enginePreload.googleAccessRevoke('one', connectionId, {
    revision: declared.revision,
  })

  assert.equal(revoked.status, 'revoked')
  assert.equal(revoked.privateAllowed, false)
  // A connection Pi keeps is asked of Pi's own file.
  assert.equal((await enginePreload.googleAccessRead('one', 'key-google-1a2b3c')).status, 'missing')
  assert.deepEqual(piCalls, [['read', 'one', 'key-google-1a2b3c']])
  await assert.rejects(enginePreload.googleAccessRead('one', 'other-1'))
  event = {} as IpcMainInvokeEvent
  await assert.rejects(enginePreload.googleAccessRead('one', connectionId))
  assert.equal(releases, 7)
})
