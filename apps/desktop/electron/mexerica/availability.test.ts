import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

// The switches as they ship. What a window shows is not what refuses these:
// each test calls the main process directly, as an IPC message would.
const requests: string[] = []
const spawned: string[] = []
const opened: string[] = []
const listening: unknown[] = []

mock.module('../atlas/client.ts', {
  namedExports: {
    call: async (_method: string, path: string) => {
      requests.push(path)

      return { token: 'join-token', expiresAt: '2026-01-01T00:00:00Z', apiUrl: null }
    },
  },
})
mock.module('../account-request.ts', {
  namedExports: { signedIn: async () => ({}), stillCurrent: () => {} },
})
mock.module('node:child_process', {
  namedExports: {
    spawn: (command: string) => {
      spawned.push(command)
      throw new Error('ssh must not start')
    },
  },
})
mock.module('electron', {
  namedExports: {
    shell: {
      openExternal: async (url: string) => {
        opened.push(url)
      },
    },
  },
})
mock.module('../auth/callback-server.ts', {
  namedExports: {
    LOGIN_TIMEOUT_MS: 1,
    listenOnLoopback: async (server: unknown) => {
      listening.push(server)

      return 1
    },
    onCallback: () => {},
  },
})

const { boxJoinToken } = await import('../atlas/boxes.ts')
const { sshJoin } = await import('../main/ssh-join.ts')
const { runPasskeyCeremony } = await import('../auth/passkey.ts')

test('the one-time command asks the backend for no pairing credential', async () => {
  await assert.rejects(boxJoinToken(), /not available yet/u)
  assert.deepEqual(requests, [])
})

test('adding a computer by SSH asks for no pairing credential and starts no ssh', async () => {
  await assert.rejects(sshJoin({} as never, 'try-1', 'build-box'), /not available yet/u)
  assert.deepEqual(requests, [])
  assert.deepEqual(spawned, [])
})

test('no passkey ceremony opens a page: not to sign in or confirm, not to add one', async () => {
  for (const mode of ['get', 'create'] as const) {
    await assert.rejects(runPasskeyCeremony(mode, { challenge: 'c' }), /not available/u)
  }
  assert.deepEqual(opened, [])
  assert.deepEqual(listening, [], 'no listener is started for an answer either')
})
