import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { sessionFolder } from './grants.ts'
import { RELAY_KEY_ENV, TURN_ENV } from './homes.ts'
import { TURN_HEADER } from './relay.ts'
import { createTerminalKey } from './service.ts'

import type { AgentCliStatus } from '../../main/local-runtime/agent-cli.ts'
import type {
  LocalRuntimeControllerDeps,
  OpenabProcessOptions,
} from '../../main/local-runtime/controller-types.ts'
import type { SocketEvent } from '../../main/local-runtime/tunnel-streams.ts'
import type { AddressInfo } from 'node:net'
import type { TestContext } from 'node:test'

const SECRET = 'sk-terminal-secret'
const OWNER = 'user-1'

/** Every file under a folder, as one text. */
const written = (dir: string): string =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true, recursive: true })
        .filter((entry) => entry.isFile())
        .map((entry) => readFileSync(path.join(entry.parentPath, entry.name), 'utf8'))
        .join('\n')
    : ''

async function setup(t: TestContext, status: Partial<AgentCliStatus> = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'terminal-key-app-'))
  const calls: string[] = []
  const provider = createServer((req, res) => {
    calls.push(String(req.headers['x-api-key'] ?? req.headers.authorization))
    res.end('ok')
  })

  await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${String((provider.address() as AddressInfo).port)}`
  const env = {
    HOME: path.join(root, 'person'),
    ANTHROPIC_API_KEY: SECRET,
    ANTHROPIC_BASE_URL: base,
    OPENAI_API_KEY: SECRET,
    OPENAI_BASE_URL: base,
  }
  const app = { userId: OWNER as string | null, marks: true, status }
  const dataDir = path.join(root, 'app')
  const key = createTerminalKey({
    dataDir: () => dataDir,
    account: () => app.userId,
    serverMarks: () => Promise.resolve(app.marks),
  })
  const started: OpenabProcessOptions[] = []
  const steps = key.steps({
    prepareAgentHome: (agent, dir) => {
      const home = path.join(dir, `${agent}-home`)

      mkdirSync(home, { recursive: true })
      if (agent === 'codex') writeFileSync(path.join(home, 'config.toml'), '')

      return home
    },
    probeCli: () =>
      Promise.resolve({
        installed: true,
        path: '/cli',
        loggedIn: false,
        ...app.status,
      } as AgentCliStatus),
    createProcess: () => ({
      start: (options) => {
        started.push(options)

        return Promise.resolve({ port: 1, authKey: '', controlKey: '' })
      },
      stop: () => Promise.resolve(),
      onExit: () => () => {},
    }),
  } as Pick<LocalRuntimeControllerDeps, 'prepareAgentHome' | 'probeCli' | 'createProcess'>)

  t.after(() => {
    key.close()
    provider.close()
    provider.closeAllConnections()
    rmSync(root, { recursive: true, force: true })
  })
  const launch = async (agent: 'claude-code' | 'codex' | 'pi' | 'opencode', dir?: string) => {
    const home = steps.prepareAgentHome(agent, dir ?? path.join(dataDir, 'users', OWNER), '', env)!
    const cli = await steps.probeCli(agent, env, home)
    const process = steps.createProcess()

    await process.start({
      provider: agent,
      agentHome: home,
      env,
    } as unknown as OpenabProcessOptions)

    return { cli, home, process, secretEnv: started.at(-1)?.secretEnv }
  }
  // A runtime that takes every prompt.
  const socket = key.wrapConnect(() => {
    const listeners: ((event: SocketEvent) => void)[] = []

    return {
      readyState: 1,
      send: () => {
        const params = { sessionId: 'sess_1', requestId: 1 }

        for (const listener of listeners)
          listener({ data: JSON.stringify({ method: '_openab/session/prompt_accepted', params }) })
      },
      close: () => {},
      addEventListener: (type, listener) => {
        if (type === 'message') listeners.push(listener)
      },
    }
  })
  const prompt = (agent: 'claude-code' | 'codex' | 'pi', owner?: string) =>
    socket('transport', agent)!.send(
      JSON.stringify({
        id: 1,
        method: 'session/prompt',
        params: {
          sessionId: 'sess_1',
          _meta: owner ? { 'ai.mexerica/ownRequest': { v: 1, owner } } : {},
        },
      }),
    )
  const ask = (secretEnv: Record<string, string> | undefined) =>
    fetch(`${secretEnv?.ANTHROPIC_BASE_URL ?? ''}/v1/messages`, {
      method: 'POST',
      body: '{}',
      headers: {
        authorization: `Bearer ${secretEnv?.ANTHROPIC_AUTH_TOKEN ?? ''}`,
        [TURN_HEADER]: sessionFolder('sess_1'),
      },
    })

  return { app, ask, calls, dataDir, env, key, launch, prompt, root, steps }
}

test('nothing is used before the person answers, and the question names no key', async (t) => {
  const { key, launch } = await setup(t)
  const { cli, secretEnv } = await launch('claude-code')

  assert.equal(cli.installed && cli.loggedIn, false)
  assert.equal(secretEnv, undefined)
  const state = await key.state()

  assert.equal(state.choice, undefined)
  assert.deepEqual(
    state.found.map(({ agent }) => agent),
    ['claude-code'],
  )
  assert.ok(!JSON.stringify(state).includes(SECRET))
})

test("allowed: only the person's own prompts spend it", async (t) => {
  const { ask, calls, key, launch, prompt } = await setup(t)

  await launch('claude-code')
  assert.equal((await key.choose(true)).choice, 'allow')
  const { cli, secretEnv } = await launch('claude-code')

  assert.equal(cli.installed && cli.loggedIn, true)
  assert.equal((await ask(secretEnv)).status, 400)
  prompt('claude-code', OWNER)
  assert.equal((await ask(secretEnv)).status, 200)
  prompt('claude-code', 'user-2')
  assert.equal((await ask(secretEnv)).status, 400)
  prompt('claude-code')
  assert.equal((await ask(secretEnv)).status, 400)
  assert.deepEqual(calls, [SECRET])
})

test('the key is in no file of the app and in nothing an agent gets', async (t) => {
  const { dataDir, key, launch } = await setup(t)

  await launch('claude-code')
  await key.choose(true)
  for (const agent of ['claude-code', 'codex', 'pi'] as const) {
    const { home, secretEnv } = await launch(agent)

    assert.ok(secretEnv?.[RELAY_KEY_ENV])
    assert.ok(!JSON.stringify([secretEnv, key.probe(home)]).includes(SECRET), agent)
  }
  assert.ok(!written(dataDir).includes(SECRET))
  const users = path.join(dataDir, 'users', OWNER)

  assert.match(
    readFileSync(path.join(users, 'codex-home', 'config.toml'), 'utf8'),
    new RegExp(`env_http_headers = \\{ "${TURN_HEADER}" = "${TURN_ENV}" \\}`, 'u'),
  )
  assert.equal(statSync(path.join(users, 'terminal-key.json')).mode & 0o777, 0o600)
})

test('refused: never used, never asked again, and changed in settings', async (t) => {
  const { ask, key, launch, prompt } = await setup(t)

  await launch('claude-code')
  await key.choose(true)
  const first = await launch('claude-code')

  prompt('claude-code', OWNER)
  assert.equal((await key.choose(false)).choice, 'deny')
  // What was running loses it at once, before it starts again.
  assert.equal((await ask(first.secretEnv)).status, 400)
  const { cli, secretEnv } = await launch('claude-code')

  assert.equal(cli.installed && cli.loggedIn, false)
  assert.equal(secretEnv, undefined)
  assert.equal((await key.state()).choice, 'deny')
})

test('a refusal takes the relay out of Pi, and leaves what the person set there', async (t) => {
  const { dataDir, key, launch } = await setup(t)
  const dir = path.join(dataDir, 'users', OWNER, 'pi-home', '.pi', 'agent')

  mkdirSync(dir, { recursive: true })
  writeFileSync(
    path.join(dir, 'models.json'),
    JSON.stringify({ providers: { mine: { api: 'x' } } }),
  )
  await launch('pi')
  await key.choose(true)
  await launch('pi')
  assert.match(written(dir), /127\.0\.0\.1/u)
  await key.choose(false)
  await launch('pi')
  assert.deepEqual(JSON.parse(readFileSync(path.join(dir, 'models.json'), 'utf8')), {
    providers: { mine: { api: 'x' } },
  })
})

test('what is connected in the app comes first', async (t) => {
  const { app, key, launch } = await setup(t)

  await launch('claude-code')
  await key.choose(true)
  app.status = { loggedIn: true } as Partial<AgentCliStatus>
  assert.equal((await launch('claude-code')).secretEnv, undefined)
  app.status = { loggedIn: false, customProvider: 'house' } as Partial<AgentCliStatus>
  assert.equal((await launch('claude-code')).secretEnv, undefined)
  app.status = { loggedIn: null } as Partial<AgentCliStatus>
  assert.equal((await launch('claude-code')).secretEnv, undefined)
  assert.deepEqual((await key.state()).found, [])
})

test('an added agent, another agent and another account never get it', async (t) => {
  const { app, dataDir, key, launch } = await setup(t)

  await launch('claude-code')
  await key.choose(true)
  const added = path.join(dataDir, 'instances', 'i1', 'users', OWNER)

  assert.equal((await launch('claude-code', added)).secretEnv, undefined)
  assert.equal((await launch('opencode')).secretEnv, undefined)
  app.userId = 'user-2'
  assert.equal((await launch('claude-code')).secretEnv, undefined)
  assert.deepEqual(await key.state(), { found: [] })
})

test('a server that does not say whose request it is: nothing is asked', async (t) => {
  const { app, key, launch } = await setup(t)

  await launch('claude-code')
  app.marks = false
  assert.deepEqual(await key.state(), { found: [] })
})

test('a check while Codex runs keeps its address', async (t) => {
  const { dataDir, env, key, launch, steps } = await setup(t)
  const users = path.join(dataDir, 'users', OWNER)

  await launch('codex')
  await key.choose(true)
  const { process } = await launch('codex')
  const config = path.join(users, 'codex-home', 'config.toml')

  steps.prepareAgentHome('codex', users, '', env)
  assert.match(readFileSync(config, 'utf8'), /127\.0\.0\.1/u)
  await process.stop()
  steps.prepareAgentHome('codex', users, '', env)
  assert.doesNotMatch(readFileSync(config, 'utf8'), /127\.0\.0\.1/u)
})
