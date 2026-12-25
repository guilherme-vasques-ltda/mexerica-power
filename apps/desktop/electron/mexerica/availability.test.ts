import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mock, test } from 'node:test'

// The switches as they ship. What a window shows is not what refuses these:
// each test calls the main process directly, as an IPC message would.
const requests: string[] = []
let named: string | null = null
let switched = false
const spawned: string[][] = []
const stdin: string[] = []
const opened: string[] = []
const listening: unknown[] = []

mock.module('../atlas/client.ts', {
  namedExports: {
    call: async (_method: string, path: string) => {
      requests.push(path)

      return { token: 'join-token', expiresAt: '2026-01-01T00:00:00Z', apiUrl: named }
    },
  },
})
mock.module('../account-request.ts', {
  namedExports: {
    signedIn: async () => ({ api: 'https://signed-in.example.test' }),
    stillCurrent: () => {
      if (switched) throw new Error('account changed')
    },
  },
})
mock.module('node:child_process', {
  namedExports: {
    spawn: (command: string, args: string[]) => {
      spawned.push([command, ...args])
      const stream = () =>
        Object.assign(new EventEmitter(), { end: (text: string) => stdin.push(text) })
      const child = Object.assign(new EventEmitter(), {
        stdin: stream(),
        stdout: stream(),
        stderr: stream(),
        kill: () => {},
      })

      setImmediate(() => child.emit('close', 255))

      return child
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

test('the one-time command asks the backend for one pairing credential', async () => {
  requests.length = 0
  const join = await boxJoinToken()

  assert.equal(join.token, 'join-token')
  // The backend named no address: the code still goes only to the one signed in to.
  assert.equal(join.apiUrl, 'https://signed-in.example.test')
  assert.deepEqual(requests, ['/agent/devices/join-tokens'])
})

test('adding a computer by SSH hands the credential to ssh on stdin only', async () => {
  requests.length = 0
  assert.deepEqual(await sshJoin({ isDestroyed: () => true } as never, 'try-1', 'build-box'), {
    ok: false,
    problem: 'unreachable',
  })
  assert.deepEqual(requests, ['/agent/devices/join-tokens'])
  assert.equal(spawned.length, 1)
  assert.equal(spawned[0]?.join(' ').includes('join-token'), false)
  // Never prompts, and leaves host key checking as the person's own ssh has it.
  assert.ok(spawned[0]?.includes('BatchMode=yes'))
  assert.doesNotMatch(spawned[0]?.join(' ') ?? '', /StrictHostKeyChecking|UserKnownHostsFile/u)
  assert.equal(stdin.length, 1)
  assert.match(stdin[0] ?? '', /NUPHOS_JOIN_TOKEN='join-token'/u)
  assert.match(stdin[0] ?? '', /NUPHOS_API_URL='https:\/\/signed-in\.example\.test'/u)
})

test('the code keeps the server its backend named', async () => {
  named = 'https://api.example.test'
  try {
    assert.equal((await boxJoinToken()).apiUrl, named)
  } finally {
    named = null
  }
})

test('a code that arrives after the account changed is dropped, and SSH never starts', async () => {
  spawned.length = 0
  switched = true
  try {
    await assert.rejects(boxJoinToken(), /account changed/u)
    await assert.rejects(sshJoin({} as never, 'try-3', 'build-box'), /account changed/u)
    assert.deepEqual(spawned, [])
  } finally {
    switched = false
  }
})

test('adding a computer by SSH refuses a target that is not a host', async () => {
  requests.length = 0
  spawned.length = 0
  await assert.rejects(sshJoin({} as never, 'try-2', '-oProxyCommand=x'), /Expected an SSH host/u)
  assert.deepEqual(requests, [])
  assert.deepEqual(spawned, [])
})

test('a passkey ceremony opens the product page and listens only for its own answer', async () => {
  for (const mode of ['get', 'create'] as const) {
    opened.length = 0
    listening.length = 0
    // The mocked wait is 1 ms: with no answer the ceremony ends as a timeout, never as a refusal.
    await assert.rejects(runPasskeyCeremony(mode, { challenge: 'c' }), /passkey_timeout/u)
    assert.equal(opened.length, 1)
    const page = new URL(opened[0] ?? '')

    assert.equal(page.pathname, '/passkey')
    assert.equal(new URLSearchParams(page.hash.slice(1)).get('mode'), mode)
    assert.match(
      new URLSearchParams(page.hash.slice(1)).get('redirect') ?? '',
      /^http:\/\/127\.0\.0\.1:1\/callback$/u,
    )
    assert.equal(listening.length, 1)
  }
})
