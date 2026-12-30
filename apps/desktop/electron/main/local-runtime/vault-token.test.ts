// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  claudeTokens,
  cliVault,
  openVaultSocket,
  readClaudeToken,
  VaultItemGone,
  withVaultToken,
  writeVaultRef,
} from './vault-token.ts'

import type { AgentCliStatus } from './agent-cli.ts'
import type { LocalRuntimeControllerDeps } from './controller-types.ts'
import type { ComputerVault } from './vault-token.ts'

/** Asks as the adapter does (nuphosVaultToken in runtime/image/session-home.mjs). */
function nuphosVaultToken(env: Record<string, string>): Promise<string | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    const socket = net.connect(env.NUPHOS_VAULT_SOCKET ?? '', () =>
      socket.write(env.NUPHOS_VAULT_KEY ?? ''),
    )

    socket.on('data', (chunk: Buffer) => chunks.push(chunk))
    socket.on('error', () => socket.destroy())
    socket.on('close', () => resolve(Buffer.concat(chunks).toString('utf8').trim() || null))
  })
}

test('the adapter gets the token as the host reads it now, and only with the key', async () => {
  let shared: string | null = 'sk-ant-oat01-fictional-host'
  let reads = 0
  const { env } = openVaultSocket(() => {
    reads += 1

    return Promise.resolve(shared)
  })

  assert.equal(await nuphosVaultToken(env), 'sk-ant-oat01-fictional-host')
  // Unshared: the next session asks again and gets nothing.
  shared = null
  assert.equal(await nuphosVaultToken(env), null)
  assert.equal(reads, 2)
  // A read that fails is no token; a wrong key never reaches the vault.
  const { env: failing } = openVaultSocket(() => Promise.reject(new Error('not shared')))

  assert.equal(await nuphosVaultToken(failing), null)
  assert.equal(await nuphosVaultToken({ ...env, NUPHOS_VAULT_KEY: 'x'.repeat(64) }), null)
  assert.equal(reads, 2)
})

const shared = {
  'alice/claude': 'sk-ant-oat01-fictional-alice\n',
  'alice/note': 'not a token',
  'bob/claude': 'sk-ant-oat01-fictional-bob',
} as Record<string, string>
const vault: ComputerVault = {
  list: () =>
    Promise.resolve({
      vaults: ['alice'],
      items: [
        { userId: 'alice', name: 'Alice', item: 'claude' },
        { userId: 'alice', name: 'Alice', item: 'note' },
        { userId: 'bob', name: 'Bob', item: 'claude' },
        { userId: 'bob', name: 'Bob', item: 'gone' },
      ],
    }),
  read: ({ owner, item }) => {
    const value = shared[`${owner}/${item}`]

    return value === undefined ? Promise.reject(new Error('not shared')) : Promise.resolve(value)
  },
}

test('only the items that are Claude Code tokens are offered, never their values', async () => {
  assert.deepEqual(await claudeTokens(vault), {
    vaults: ['alice'],
    tokens: [
      { owner: 'alice', ownerName: 'Alice', item: 'claude' },
      { owner: 'bob', ownerName: 'Bob', item: 'claude' },
    ],
  })
  assert.equal(
    await readClaudeToken(vault, { owner: 'alice', item: 'claude' }),
    'sk-ant-oat01-fictional-alice',
  )
  // Not a token, or no longer shared: not signed in.
  assert.equal(await readClaudeToken(vault, { owner: 'alice', item: 'note' }), null)
  assert.equal(await readClaudeToken(vault, { owner: 'bob', item: 'gone' }), null)
})

test('a computer lists with its own credential what is shared with it', async (t) => {
  const asked: { url: string; authorization?: string }[] = []
  let reply: Response = Response.json({ vaults: [], items: [] })

  t.mock.method(globalThis, 'fetch', (url: string, init: RequestInit) => {
    asked.push({ url, authorization: (init.headers as Record<string, string>).authorization })

    return Promise.resolve(reply)
  })
  const cli = cliVault({ apiUrl: 'https://api.test', credential: 'nbx_test' }, 'nuphos')

  assert.deepEqual(await cli.list(), { vaults: [], items: [] })
  assert.deepEqual(asked, [
    { url: 'https://api.test/vault/computer/items', authorization: 'Bearer nbx_test' },
  ])
  reply = new Response('', { status: 503 })
  await assert.rejects(cli.list(), /503/u)
})

test('only Claude Code starts with the token its directory names, while it is shared', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'nuphos-vault-ref-'))
  const dir = path.join(root, 'users', 'u1')
  const present = { installed: true, loggedIn: false, path: '/bin/claude' } as AgentCliStatus
  const started: Record<string, NodeJS.ProcessEnv> = {}
  const probed: Record<string, NodeJS.ProcessEnv> = {}
  let shared = true

  t.after(() => rmSync(root, { recursive: true, force: true }))
  const deps = withVaultToken(
    {
      dataDir: () => root,
      userEnv: () => Promise.resolve({ PATH: '/bin' }),
      probeCli: (provider: string, env: NodeJS.ProcessEnv) => {
        probed[provider] = env

        return Promise.resolve(present)
      },
      createProcess: () => ({
        start: (options: { provider: string; env: NodeJS.ProcessEnv }) => {
          started[options.provider] = options.env

          return Promise.resolve({})
        },
        stop: () => Promise.resolve(),
        onExit: () => () => {},
      }),
      vault: {
        list: () => Promise.resolve({ vaults: [], items: [] }),
        read: () =>
          shared ? Promise.resolve('sk-ant-oat01-fictional') : Promise.reject(new VaultItemGone()),
      },
    } as unknown as LocalRuntimeControllerDeps,
    () => 'u1',
  )
  const start = (provider: string) =>
    deps.createProcess().start({ provider, env: { PATH: '/bin' } } as never)

  // Its own login: told of no token.
  assert.deepEqual(await deps.probeCli('claude-code', {}, undefined), present)
  await start('claude-code')
  assert.equal(started['claude-code']?.NUPHOS_VAULT_SOCKET, undefined)
  writeVaultRef(dir, { owner: 'alice', item: 'claude' })
  // The environment every agent shares never holds it.
  assert.deepEqual(await deps.userEnv(), { PATH: '/bin' })
  await start('claude-code')
  await start('codex')
  const env = started['claude-code'] ?? {}

  assert.equal(env.PATH, '/bin')
  assert.equal(typeof env.NUPHOS_VAULT_SOCKET, 'string')
  assert.match(env.NUPHOS_VAULT_KEY ?? '', /^[0-9a-f]{64}$/u)
  assert.deepEqual(started.codex, { PATH: '/bin' })
  // Its own home holds no login: the token is its sign-in. Other agents keep their own.
  assert.deepEqual(await deps.probeCli('claude-code', {}, undefined), {
    ...present,
    loggedIn: true,
  })
  // The probe reads the Vault itself: it is handed no socket and no key.
  assert.deepEqual(probed['claude-code'], {})
  assert.deepEqual(await deps.probeCli('codex', {}, undefined), present)
  assert.deepEqual(probed.codex, {})
  // Unshared or revoked: not signed in.
  shared = false
  assert.deepEqual(await deps.probeCli('claude-code', {}, undefined), {
    ...present,
    loggedIn: false,
  })
  writeVaultRef(dir, null)
  await start('claude-code')
  assert.equal(started['claude-code']?.NUPHOS_VAULT_SOCKET, undefined)
  assert.deepEqual(await deps.probeCli('claude-code', {}, undefined), present)
})

test('a token key reads only in the session that opened it', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'nuphos-vault-switch-'))
  const started: Record<string, string>[] = []
  let userId: string | null = 'u1'
  let session = 1
  let hold: Promise<void> | undefined

  t.after(() => rmSync(root, { recursive: true, force: true }))
  const deps = withVaultToken(
    {
      dataDir: () => root,
      probeCli: () => Promise.resolve({ installed: true, loggedIn: false, path: '/bin/claude' }),
      createProcess: () => ({
        start: (options: { env: Record<string, string> }) => {
          started.push(options.env)

          return Promise.resolve({})
        },
        stop: () => Promise.resolve(),
        onExit: () => () => {},
      }),
      vault: {
        list: () => Promise.resolve({ vaults: [], items: [] }),
        read: async ({ item }: { item: string }) => {
          await hold

          return `sk-ant-oat01-${item}`
        },
      },
    } as unknown as LocalRuntimeControllerDeps,
    () => userId,
    () => session,
  )
  const start = async () => {
    const agent = deps.createProcess()

    await agent.start({ provider: 'claude-code', env: { PATH: '/bin' } } as never)

    return { env: started.at(-1) ?? {}, stop: () => agent.stop() }
  }

  writeVaultRef(path.join(root, 'users', 'u1'), { owner: 'alice', item: 'first' })
  writeVaultRef(path.join(root, 'users', 'u2'), { owner: 'bob', item: 'second' })
  const first = (await start()).env

  assert.equal(await nuphosVaultToken(first), 'sk-ant-oat01-first')
  // Another account: the first key reads nothing, not even the second account's token.
  userId = 'u2'
  session += 1
  assert.equal(await nuphosVaultToken(first), null)
  const second = (await start()).env

  assert.notEqual(second.NUPHOS_VAULT_KEY, first.NUPHOS_VAULT_KEY)
  assert.equal(await nuphosVaultToken(second), 'sk-ant-oat01-second')
  // Signed out and back in as the first account: a key from an earlier session stays dead.
  userId = null
  session += 1
  userId = 'u1'
  session += 1
  assert.equal(await nuphosVaultToken(first), null)
  assert.equal(await nuphosVaultToken(second), null)
  const again = await start()

  assert.equal(await nuphosVaultToken(again.env), 'sk-ant-oat01-first')
  // A read under way when the session ends answers nothing.
  let release = () => {}

  hold = new Promise((resolve) => {
    release = resolve
  })
  const pending = nuphosVaultToken(again.env)

  await new Promise((resolve) => setTimeout(resolve, 20))
  session += 1
  release()
  assert.equal(await pending, null)
  hold = undefined
  // Stopping the agent closes its socket too.
  const last = await start()

  assert.equal(await nuphosVaultToken(last.env), 'sk-ant-oat01-first')
  await last.stop()
  assert.equal(await nuphosVaultToken(last.env), null)
})

test('an agent that exits on its own or fails to start closes its socket, and only its own', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'nuphos-vault-exit-'))
  const agents: { env: Record<string, string>; exit: (code: number | null) => void }[] = []
  let fail = false

  t.after(() => rmSync(root, { recursive: true, force: true }))
  const deps = withVaultToken(
    {
      dataDir: () => root,
      probeCli: () => Promise.resolve({ installed: true, loggedIn: false, path: '/bin/claude' }),
      createProcess: () => {
        const listeners = new Set<(code: number | null) => void>()

        return {
          start: (options: { env: Record<string, string> }) => {
            agents.push({
              env: options.env,
              exit: (code) => {
                for (const listener of listeners) listener(code)
              },
            })

            return fail ? Promise.reject(new Error('did not come up')) : Promise.resolve({})
          },
          stop: () => Promise.resolve(),
          onExit: (listener: (code: number | null) => void) => {
            listeners.add(listener)

            return () => listeners.delete(listener)
          },
        }
      },
      vault: {
        list: () => Promise.resolve({ vaults: [], items: [] }),
        read: () => Promise.resolve('sk-ant-oat01-fictional'),
      },
    } as unknown as LocalRuntimeControllerDeps,
    () => 'u1',
    () => 1,
  )
  const start = async () => {
    await deps
      .createProcess()
      .start({ provider: 'claude-code', env: { PATH: '/bin' } } as never)
      .catch(() => null)
    const agent = agents.at(-1)

    assert.ok(agent)

    return agent
  }

  writeVaultRef(path.join(root, 'users', 'u1'), { owner: 'alice', item: 'claude' })
  const first = await start()

  assert.equal(await nuphosVaultToken(first.env), 'sk-ant-oat01-fictional')
  // It exits on its own: its key reads nothing, and the restart in the same session gets a new one.
  first.exit(1)
  assert.equal(await nuphosVaultToken(first.env), null)
  const second = await start()

  assert.notEqual(second.env.NUPHOS_VAULT_KEY, first.env.NUPHOS_VAULT_KEY)
  assert.notEqual(second.env.NUPHOS_VAULT_SOCKET, first.env.NUPHOS_VAULT_SOCKET)
  assert.equal(await nuphosVaultToken(second.env), 'sk-ant-oat01-fictional')
  // A late exit of the earlier process leaves the later one's socket open.
  first.exit(null)
  assert.equal(await nuphosVaultToken(second.env), 'sk-ant-oat01-fictional')
  second.exit(1)
  assert.equal(await nuphosVaultToken(second.env), null)
  // A start that fails closes the socket it was handed.
  fail = true
  const failed = await start()

  assert.equal(typeof failed.env.NUPHOS_VAULT_SOCKET, 'string')
  assert.equal(await nuphosVaultToken(failed.env), null)
  fail = false
  const third = await start()

  assert.notEqual(third.env.NUPHOS_VAULT_KEY, failed.env.NUPHOS_VAULT_KEY)
  assert.equal(await nuphosVaultToken(third.env), 'sk-ant-oat01-fictional')
})

test('each start has a key of its own, and closing it drops connections already open', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'nuphos-vault-own-'))
  const started: Record<string, string>[] = []
  let session = 1
  let hold = Promise.resolve()
  let reading = () => true

  t.after(() => rmSync(root, { recursive: true, force: true }))
  const deps = withVaultToken(
    {
      dataDir: () => root,
      probeCli: () => Promise.resolve({ installed: true, loggedIn: false, path: '/bin/claude' }),
      createProcess: () => ({
        start: (options: { env: Record<string, string> }) => {
          started.push(options.env)

          return Promise.resolve({})
        },
        stop: () => Promise.resolve(),
        onExit: () => () => true,
      }),
      vault: {
        list: () => Promise.resolve({ vaults: [], items: [] }),
        read: async () => {
          reading()
          await hold

          return 'sk-ant-oat01-fictional'
        },
      },
    } as unknown as LocalRuntimeControllerDeps,
    () => 'u1',
    () => session,
  )
  const start = async () => {
    const agent = deps.createProcess()

    const options = { provider: 'claude-code', env: { PATH: '/bin' } } as never

    await agent.start(options)
    const env = started.at(-1)

    assert.ok(env)

    return { env, stop: () => agent.stop(), again: () => agent.start(options) }
  }

  writeVaultRef(path.join(root, 'users', 'u1'), { owner: 'alice', item: 'claude' })
  // A probe hands out nothing, so nothing is left open without an agent.
  await deps.probeCli('claude-code', {}, undefined)
  assert.equal(started.length, 0)
  // Two starts in the same session: two keys, and stopping one leaves the other.
  const first = await start()
  const second = await start()

  assert.notEqual(second.env.NUPHOS_VAULT_KEY, first.env.NUPHOS_VAULT_KEY)
  assert.notEqual(second.env.NUPHOS_VAULT_SOCKET, first.env.NUPHOS_VAULT_SOCKET)
  // A process starts once: a second start is refused and hands out nothing.
  const count = started.length

  await assert.rejects(second.again())
  assert.equal(started.length, count)
  assert.equal(await nuphosVaultToken(second.env), 'sk-ant-oat01-fictional')
  await first.stop()
  assert.equal(await nuphosVaultToken(first.env), null)
  assert.equal(await nuphosVaultToken(second.env), 'sk-ant-oat01-fictional')
  // An agent of an earlier session stopped late leaves the newer one's key.
  session += 1
  const third = await start()

  await second.stop()
  assert.equal(await nuphosVaultToken(third.env), 'sk-ant-oat01-fictional')
  // A connection already open when its agent stops gets nothing, even once the read answers.
  let release = () => true

  hold = new Promise((resolve) => {
    release = () => {
      resolve()

      return true
    }
  })
  const asked = new Promise<boolean>((resolve) => {
    reading = () => {
      resolve(true)

      return true
    }
  })
  const pending = nuphosVaultToken(third.env)

  await asked
  await third.stop()
  release()
  assert.equal(await pending, null)
})

test('a Vault read that fails for another reason leaves the sign-in unknown', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'nuphos-vault-flaky-'))
  const present = { installed: true, loggedIn: false, path: '/bin/claude' } as AgentCliStatus
  const reads: (() => Promise<string>)[] = [
    () => Promise.reject(Object.assign(new Error('timed out'), { killed: true })),
    () => Promise.reject(new Error('Could not reach Nuphos')),
    () => Promise.resolve('not a token'),
    () => Promise.reject(new VaultItemGone()),
    () => Promise.resolve('sk-ant-oat01-fictional'),
  ]

  t.after(() => rmSync(root, { recursive: true, force: true }))
  t.mock.method(console, 'warn', () => {})
  writeVaultRef(path.join(root, 'users', 'u1'), { owner: 'alice', item: 'claude' })
  const deps = withVaultToken(
    {
      dataDir: () => root,
      probeCli: () => Promise.resolve(present),
      createProcess: () => ({}),
      vault: {
        list: () => Promise.resolve({ vaults: [], items: [] }),
        read: () => reads.shift()!(),
      },
    } as unknown as LocalRuntimeControllerDeps,
    () => 'u1',
  )
  const states = []

  for (let i = 0; i < 5; i++) {
    const cli = await deps.probeCli('claude-code', {}, undefined)

    assert.ok(cli.installed)
    states.push(cli.loggedIn)
  }
  // A failed read cannot tell; only a value that is no token, or an item no longer shared, is out.
  assert.deepEqual(states, [null, null, false, false, true])
})

test('the CLI vault tells an item that is gone from a read that failed', async (t) => {
  if (process.platform === 'win32') return t.skip('needs a shell script')
  const root = mkdtempSync(path.join(os.tmpdir(), 'nuphos-vault-cli-'))
  const fake = (name: string, body: string) => {
    const file = path.join(root, name)

    writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o700 })

    return cliVault({ apiUrl: 'https://api.test', credential: 'nbx_test' }, file)
  }
  const ref = { owner: 'alice', item: 'claude' }

  t.after(() => rmSync(root, { recursive: true, force: true }))
  await assert.rejects(
    fake(
      'gone',
      'echo "nuphos: Item not found, or not shared with this computer" >&2; exit 1',
    ).read(ref),
    VaultItemGone,
  )
  await assert.rejects(
    fake('down', 'echo "nuphos: Could not reach Nuphos: timed out" >&2; exit 1').read(ref),
    (error) => !(error instanceof VaultItemGone),
  )
  await assert.rejects(
    fake('nokey', 'echo "nuphos: this computer has no vault key: add it" >&2; exit 1').read(ref),
    VaultItemGone,
  )
  assert.equal(await fake('ok', 'echo sk-ant-oat01-fictional').read(ref), 'sk-ant-oat01-fictional')
})

test('a selected Vault token never reads the secret or falls back to other usage', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'vault-usage-'))
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({}))
  const readUsage = t.mock.fn<LocalRuntimeControllerDeps['readUsage']>(
    async (provider, _env, bindAccount) => {
      if (provider === 'codex') bindAccount?.('bound-account')

      return 'default'
    },
  )
  const readVault = t.mock.fn(async () => 'sk-ant-oat01-fictional')

  try {
    const dir = path.join(root, 'users', 'u1')
    const deps = withVaultToken(
      {
        dataDir: () => root,
        readUsage,
        vault: {
          list: () => Promise.resolve({ vaults: [], items: [] }),
          read: readVault,
        },
      } as unknown as LocalRuntimeControllerDeps,
      () => 'u1',
    )

    assert.equal(await deps.readUsage('claude-code', {}), 'default')
    writeVaultRef(dir, { owner: 'test-owner', item: 'claude' })
    const accounts: string[] = []

    assert.equal(await deps.readUsage('codex', {}, (account) => accounts.push(account)), 'default')
    assert.deepEqual(accounts, ['bound-account'])
    assert.deepEqual(await deps.readUsage('claude-code', {}), {
      usageUnavailable: 'unsupported-credential',
    })
    assert.equal(readUsage.mock.callCount(), 2)
    assert.equal(readVault.mock.callCount(), 0)
    assert.equal(fetch.mock.callCount(), 0)

    writeVaultRef(dir, null)
    assert.equal(await deps.readUsage('claude-code', {}), 'default')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
