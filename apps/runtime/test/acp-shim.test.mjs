// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { execSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import { mkdtemp, readdir, realpath, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { syncBuiltinESMExports } from 'node:module'
import { createInterface } from 'node:readline'
import { mock, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  SESSION_META,
  SPAWN_ENV_META,
  agentEnv,
  nuphosToolsProblem,
  processTree,
  runShim,
} from '../image/acp-shim.mjs'
import { nuphosSessionHomeEnv } from '../image/session-home.mjs'

// A native ACP agent stand-in: answers every request with what it was asked and
// the env it runs under, so the test can see exactly what reached the agent.
const FAKE_AGENT = `
const rl = require('node:readline').createInterface({ input: process.stdin })
let sessions = 0
rl.on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  const seen = { method: m.method, params: m.params, pid: process.pid, env: {
    HOME: process.env.HOME, NUPHOS_TOKEN: process.env.NUPHOS_TOKEN, EXTRA: process.env.EXTRA,
    GROK_HOME: process.env.GROK_HOME, NUPHOS_AGENT_HOME: process.env.NUPHOS_AGENT_HOME,
    XDG_DATA_HOME: process.env.XDG_DATA_HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
    OPENCODE_DISABLE_AUTOUPDATE: process.env.OPENCODE_DISABLE_AUTOUPDATE,
    OPENCODE_CONFIG_CONTENT: process.env.OPENCODE_CONFIG_CONTENT,
    MEXERICA_COMPATIBLE_BRIDGE: process.env.MEXERICA_COMPATIBLE_BRIDGE,
    DSH_HOME: process.env.DSH_HOME, OPENAB_CREDENTIALS_DIR: process.env.OPENAB_CREDENTIALS_DIR,
    NODE_OPTIONS: process.env.NODE_OPTIONS, NUPHOS_ADOPT_FD: process.env.NUPHOS_ADOPT_FD,
    AGENT_CLI_CREDENTIAL_STORE: process.env.AGENT_CLI_CREDENTIAL_STORE,
    OPENCODE_SERVER_PASSWORD: process.env.OPENCODE_SERVER_PASSWORD ? 'set' : '' }, cwd: process.cwd() }
  const result = m.method === 'session/new' ? { sessionId: 's' + ++sessions, configOptions: [], seen } : { seen }
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }) + '\\n')
})
`

async function withShim(provider, run, agentScript = FAKE_AGENT, readOpenCodeRefusal, options) {
  const home = await mkdtemp(join(tmpdir(), 'nuphos-shim-test-'))
  const input = new PassThrough()
  const output = new PassThrough()
  const children = []
  const replies = new Map()
  const notifications = []
  const outputs = []
  const exits = []
  const logs = []
  createInterface({ input: output }).on('line', (line) => {
    const message = JSON.parse(line)
    outputs.push(message)
    if (message.method) notifications.push(message)
    replies.get(message.id)?.(message)
  })
  const { runtimeEnv, ...rest } = options ?? {}
  runShim({
    provider,
    input,
    output,
    runtimeEnv: { HOME: home, PATH: process.env.PATH, ...runtimeEnv },
    // Mexerica: an OpenCode whose version cannot be read is taken as 2.x; these fakes are 1.x.
    acceptsPure: async () => true,
    spawnAgent: (command, env, handoff, filterStderr, cwd) => {
      const child = spawn(process.execPath, ['-e', agentScript], {
        cwd,
        env: { ...env, FAKE_STATUS_PORT: command.includes('--port') ? command.at(-1) : '' },
        stdio: ['pipe', 'pipe', filterStderr ? 'pipe' : 'inherit', ...(handoff ? ['pipe'] : [])],
      })
      children.push({ command, child, env })
      return child
    },
    onExit: (code) => exits.push(code),
    settleMs: 20,
    refusalPollMs: 50,
    refusalQuietMs: 200,
    ...(readOpenCodeRefusal ? { readOpenCodeRefusal } : {}),
    log: (message) => logs.push(message),
    ...rest,
  })
  let id = 0
  const call = (method, params) =>
    new Promise((resolve) => {
      replies.set(++id, resolve)
      input.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    })
  try {
    await run({ call, input, children, home, notifications, outputs, exits, logs })
  } finally {
    for (const { child } of children) child.kill()
    await rm(home, { recursive: true, force: true })
  }
}

const session = (systemPrompt) => ({
  cwd: '/workspace',
  mcpServers: [],
  _meta: {
    [SESSION_META]: {
      systemPrompt,
      env: { NUPHOS_SESSION_ID: 'conversation-1', NUPHOS_TOKEN: 'token', EXTRA: 'dropped' },
    },
  },
})

test('the bridged tools check passes only when the bridge lists the tools', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'mexerica-tools-check-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  fs.writeFileSync(join(dir, 'NUPHOS_TOKEN'), 'token')
  const backend = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      const { id } = JSON.parse(body)
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({ jsonrpc: '2.0', id, result: { tools: [] } }))
    })
  })
  await new Promise((resolve) => backend.listen(0, '127.0.0.1', resolve))
  t.after(() => backend.close())
  const tools = (url) => [
    {
      name: 'nuphos-tools',
      command: process.execPath,
      args: [fileURLToPath(new URL('../image/mcp-http-bridge.mjs', import.meta.url)), url],
      env: [{ name: 'OPENAB_CREDENTIALS_DIR', value: dir }],
    },
  ]

  assert.equal(await nuphosToolsProblem([]), undefined)
  assert.equal(
    await nuphosToolsProblem(tools(`http://127.0.0.1:${backend.address().port}/mcp`)),
    undefined,
  )
  assert.match(await nuphosToolsProblem(tools('http://nuphos-backend.invalid/mcp')), /ENOTFOUND/u)
  const missing = tools('http://127.0.0.1:9/mcp')
  missing[0].args[0] = join(dir, 'no-bridge.mjs')
  assert.match(await nuphosToolsProblem(missing), /the MCP bridge exited \(1\)/u)
})

test('a session whose bridged tools cannot start fails to open, saying why', async () => {
  await withShim(
    'antigravity',
    async ({ call, home }) => {
      await call('initialize', { protocolVersion: 1 })
      const reply = await call('session/new', {
        cwd: home,
        mcpServers: [
          {
            type: 'http',
            name: 'nuphos-tools',
            url: 'http://127.0.0.1:9/mcp',
            headers: [{ name: 'Authorization', value: 'Bearer token' }],
          },
        ],
      })

      assert.equal(reply.result, undefined)
      assert.match(reply.error.message, /^The Mexerica tools could not start: .+HTTPS_PROXY/u)
    },
    FAKE_AGENT,
    undefined,
    { runtimeEnv: { OPENAB_CREDENTIALS_DIR: '/credentials' } },
  )
})

test('an OpenCode that exits while starting fails the waiting request with why', async () => {
  // As `opencode acp` 1.19.6 does when another process holds its database.
  const agent = `
    process.stderr.write('Error: Unexpected error\\n\\ndatabase is locked\\n', () => process.exit(1))
  `

  await withShim(
    'opencode',
    async ({ call, exits }) => {
      const reply = await call('initialize', { protocolVersion: 1 })

      assert.equal(
        reply.error?.message,
        'Internal error: OpenCode exited while starting: database is locked',
      )
      await new Promise((resolve) => setTimeout(resolve, 100))
      assert.deepEqual(exits, [1])
    },
    agent,
  )
})

test('an OpenCode that exits while starting gives no cause an earlier start had', async () => {
  // Only the first start names a cause.
  const agent = `
    const fs = require('node:fs')
    const marker = process.env.HOME + '/started'
    if (fs.existsSync(marker)) process.exit(1)
    fs.writeFileSync(marker, '')
    process.stderr.write('database is locked\\n', () => process.exit(1))
  `

  await withShim(
    'opencode',
    async ({ call }) => {
      const reply = await call('initialize', { protocolVersion: 1 })

      assert.equal(reply.error?.message, 'Internal error: OpenCode exited while starting')
    },
    agent,
  )
})

test('an OpenCode that exits while starting shows no line it does not know', async () => {
  const agent = `
    process.stderr.write('Error: Unexpected error\\n\\nsomething made up\\n', () => process.exit(1))
  `

  await withShim(
    'opencode',
    async ({ call }) => {
      const reply = await call('initialize', { protocolVersion: 1 })

      assert.equal(reply.error?.message, 'Internal error: OpenCode exited while starting')
    },
    agent,
  )
})

test('closing the input while the agent is starting writes no error', async () => {
  const agent = `process.stdin.on('end', () => process.exit(0)).resume()`

  await withShim(
    'opencode',
    async ({ call, input, outputs, exits }) => {
      void call('initialize', { protocolVersion: 1 })
      await new Promise((resolve) => setTimeout(resolve, 100))
      input.end()
      for (let i = 0; i < 100 && !exits.length; i++)
        await new Promise((resolve) => setTimeout(resolve, 20))

      assert.deepEqual(exits, [0])
      assert.deepEqual(outputs, [])
    },
    agent,
  )
})

const CACHED_OPEN_CODE = FAKE_AGENT.replace(
  "  const result = m.method === 'session/new'",
  "  if (m.method === 'initialize') return process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: 1, agentInfo: { name: 'OpenCode', version: '1.0.0' } } }) + '\\n')\n  const result = m.method === 'session/new'",
)

test('OpenCode starts only the configured session process when initialize is already known', async () => {
  const home = await mkdtemp(join(tmpdir(), 'mexerica-shim-cache-'))
  const shim = (build, run, platform = process.platform) =>
    withShim('opencode', run, CACHED_OPEN_CODE, undefined, {
      runtimeEnv: { HOME: home },
      agentBuild: () => build,
      platform,
    })
  try {
    const params = { protocolVersion: 1 }
    let initialized
    await shim('fixture-a', async ({ call, children }) => {
      initialized = (await call('initialize', params)).result
      assert.equal(children.length, 1)
    })
    await shim('fixture-a', async ({ call, children }) => {
      assert.deepEqual((await call('initialize', params)).result, initialized)
      assert.equal(children.length, 0)
      const { result } = await call('session/new', session(''))
      assert.equal(children.length, 1)
      assert.match(result.seen.env.HOME, /session-homes/u)
      assert.equal(result.seen.env.OPENCODE_DISABLE_AUTOUPDATE, '1')
      assert.equal(result.seen.env.NUPHOS_TOKEN, 'token')
      assert.equal(result.seen.env.EXTRA, undefined)
    })
    await shim(
      'fixture-a',
      async ({ call, children }) => {
        await call('initialize', params)
        assert.equal(children.length, 1)
      },
      'win32',
    )
    await shim('fixture-a', async ({ call, children }) => {
      await call('initialize', { ...params, clientCapabilities: { fs: {} } })
      assert.equal(children.length, 1)
    })
    await shim('fixture-b', async ({ call, children }) => {
      await call('initialize', params)
      assert.equal(children.length, 1)
    })
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('instructions return after context compaction, not after a small or invalid usage change', async () => {
  const reportingUsage = FAKE_AGENT.replace(
    "  const result = m.method === 'session/new'",
    `  if (m.method === 'session/prompt') {
    const used = Number(m.params.prompt.at(-1).text)
    const update = { sessionUpdate: 'usage_update', used }
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: m.params.sessionId, update } }) + '\\n')
  }
  const result = m.method === 'session/new'`,
  )
  await withShim(
    'antigravity',
    async ({ call }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session('Use Mexerica.'))
      const carriesInstructions = async (used) => {
        const { result } = await call('session/prompt', {
          sessionId: 's1',
          prompt: [{ type: 'text', text: String(used) }],
        })
        return result.seen.params.prompt[0].text.includes('Use Mexerica.')
      }
      assert.equal(await carriesInstructions(1000), true)
      assert.equal(await carriesInstructions(510), false)
      assert.equal(await carriesInstructions(-1), false)
      assert.equal(await carriesInstructions(100), false)
      assert.equal(await carriesInstructions(120), true)
      assert.equal(await carriesInstructions(140), false)
      await call('session/load', { ...session(''), sessionId: 's1' })
      assert.equal(await carriesInstructions(1000), false)
      assert.equal(await carriesInstructions(10), false)
      assert.equal(await carriesInstructions(20), false)
    },
    reportingUsage,
  )
})

test('a compaction command goes alone and leaves the instructions for the next prompt', async () => {
  await withShim('hermes', async ({ call }) => {
    await call('initialize', { protocolVersion: 1 })
    await call('session/new', session('Use Mexerica.'))
    const prompt = async (text) => {
      const { result } = await call('session/prompt', {
        sessionId: 's1',
        prompt: [{ type: 'text', text }],
      })
      return result.seen.params.prompt.map((block) => block.text)
    }
    assert.deepEqual(await prompt('/compress'), ['/compress'])
    const next = await prompt('hello')
    assert.equal(next.length, 2)
    assert.match(next[0], /Use Mexerica\./)
  })
})

test('OpenCode gets a new model capability on session spawn and never gets the mint capability', async (t) => {
  const tokens = ['a'.repeat(43), 'b'.repeat(43)]
  const control = 'synthetic-bridge-control'
  let grants = 0
  let override = false
  const server = createServer((request, response) => {
    assert.equal(request.url, '/session')
    assert.equal(request.method, 'POST')
    assert.equal(request.headers.authorization, `Bearer ${control}`)
    response.writeHead(201, { 'content-type': 'application/json' })
    response.write(`${JSON.stringify({ token: tokens[grants++] })}\n`)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const origin = `http://127.0.0.1:${server.address().port}`
  const runtimeEnv = {
    MEXERICA_COMPATIBLE_BRIDGE: JSON.stringify({
      origin,
      control,
      protocol: 'anthropic-messages',
      name: 'Fixture',
      models: ['model-a'],
    }),
  }
  await withShim(
    'opencode',
    async ({ call, logs }) => {
      const initialized = await call('initialize', { protocolVersion: 1 })
      const opened = await call('session/new', session(''))
      for (const [index, reply] of [initialized, opened].entries()) {
        const env = reply.result.seen.env
        assert.equal(env.MEXERICA_COMPATIBLE_BRIDGE, undefined)
        assert(!JSON.stringify(env).includes(control))
        const config = JSON.parse(env.OPENCODE_CONFIG_CONTENT)
        assert.equal(config.model, 'nuphos-custom/model-a')
        assert.deepEqual(config.provider['nuphos-custom'].options, {
          baseURL: origin,
          apiKey: tokens[index],
        })
        assert.equal(config.provider['nuphos-custom'].npm, '@ai-sdk/anthropic')
      }
      assert.equal(grants, 2)
      override = true
      const refused = await call('session/new', session(''))

      assert.match(refused.error.message, /overrides the compatible provider/u)
      assert(logs.some((line) => line === 'OpenCode wrote diagnostics; raw output omitted.'))
      assert(!logs.some((line) => line.includes('fixture-diagnostic')))
    },
    `process.stderr.write('fixture-diagnostic\\n');${FAKE_AGENT}`,
    undefined,
    {
      runtimeEnv,
      resolveOpenCodeConfig: async (_cli, env) => {
        const resolved = JSON.parse(env.OPENCODE_CONFIG_CONTENT)

        if (override) {
          resolved.provider['nuphos-custom'].models['model-a'].provider = {
            npm: '@ai-sdk/openai-compatible',
          }
        }

        return resolved
      },
    },
  )
})

test('OpenCode is given --pure under a compatible provider only when it accepts the flag', async (t) => {
  const control = 'synthetic-bridge-control'
  const server = createServer((_request, response) => {
    response.writeHead(201, { 'content-type': 'application/json' })
    response.write(`${JSON.stringify({ token: 'c'.repeat(43) })}\n`)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const runtimeEnv = {
    MEXERICA_COMPATIBLE_BRIDGE: JSON.stringify({
      origin: `http://127.0.0.1:${server.address().port}`,
      control,
      protocol: 'anthropic-messages',
      name: 'Fixture',
      models: ['model-a'],
    }),
  }
  for (const accepts of [true, false]) {
    await withShim(
      'opencode',
      async ({ call, children }) => {
        await call('initialize', { protocolVersion: 1 })
        const { seen } = (await call('session/new', session(''))).result

        assert.equal(children.at(-1).command.includes('--pure'), accepts)
        // 2.x has no status endpoint: no flags for it, and no password in its environment.
        for (const { command } of children)
          if (accepts) {
            assert.deepEqual(command.slice(0, 6), [
              'opencode',
              'acp',
              '--pure',
              '--hostname',
              '127.0.0.1',
              '--port',
            ])
            assert.equal(command.length, 7)
          } else assert.deepEqual(command, ['opencode', 'acp'])
        assert.equal(seen.env.OPENCODE_SERVER_PASSWORD, accepts ? 'set' : '')
      },
      FAKE_AGENT,
      undefined,
      {
        runtimeEnv,
        acceptsPure: async () => accepts,
        resolveOpenCodeConfig: async (_cli, env) => JSON.parse(env.OPENCODE_CONFIG_CONTENT),
      },
    )
  }
})

test('OpenCode 2.x without a compatible provider is started with no status endpoint', async () => {
  for (const accepts of [true, false])
    await withShim(
      'opencode',
      async ({ call, children }) => {
        await call('initialize', { protocolVersion: 1 })
        const { seen } = (await call('session/new', session(''))).result

        for (const { command } of children)
          assert.equal(command.length, accepts ? 6 : 2, command.join(' '))
        assert.deepEqual(children.at(-1).command.slice(0, 2), ['opencode', 'acp'])
        assert.equal(seen.env.OPENCODE_SERVER_PASSWORD, accepts ? 'set' : '')
      },
      FAKE_AGENT,
      undefined,
      { acceptsPure: async () => accepts },
    )
})

test('grok opens the session under its own env and takes the instructions as rules', async () => {
  await withShim('grok', async ({ call, children, home }) => {
    const init = await call('initialize', {
      protocolVersion: 1,
      clientCapabilities: { terminal: true, fs: { readTextFile: true } },
    })
    assert.equal(init.result.seen.method, 'initialize')
    // Commands run in the agent's own process, never in the gateway's.
    assert.deepEqual(init.result.seen.params.clientCapabilities, {
      terminal: false,
      fs: { readTextFile: true },
    })
    const reply = await call('session/new', session('Be Nuphos.'))
    const { seen } = reply.result

    // Respawned once, and the replayed initialize never reached the client.
    assert.equal(children.length, 2)
    assert.deepEqual(children[1].command, ['grok', 'agent', '--no-leader', 'stdio'])
    assert.notEqual(seen.pid, init.result.seen.pid)
    assert.equal(seen.env.NUPHOS_TOKEN, 'token')
    assert.equal(seen.env.EXTRA, undefined)
    assert.match(seen.env.HOME, /\.mexerica\/session-homes\/[0-9a-f]{64}$/)
    assert.equal(seen.env.GROK_HOME, join(home, '.grok'))
    assert.equal(seen.params._meta.rules, 'Be Nuphos.')

    const prompt = await call('session/prompt', {
      sessionId: 's1',
      prompt: [{ type: 'text', text: 'hi' }],
    })
    assert.deepEqual(prompt.result.seen.params.prompt, [{ type: 'text', text: 'hi' }])
  })
})

test('a teammate reloading the session restarts the agent in their own home, and back', async () => {
  await withShim('grok', async ({ call, children }) => {
    const load = (actor) => {
      const params = session('Be Nuphos.')
      const env = {
        ...params._meta[SESSION_META].env,
        ...(actor ? { NUPHOS_SESSION_ACTOR: actor } : {}),
      }
      return call('session/load', {
        ...params,
        sessionId: 's1',
        _meta: { [SESSION_META]: { ...params._meta[SESSION_META], env } },
      })
    }
    await call('initialize', { protocolVersion: 1 })
    const owner = (await load()).result.seen
    const again = (await load()).result.seen
    const guest = (await load('guest')).result.seen
    const back = (await load()).result.seen

    // Same principal: same process. A different home: a new agent each time.
    assert.equal(again.pid, owner.pid)
    assert.notEqual(guest.env.HOME, owner.env.HOME)
    assert.notEqual(guest.pid, owner.pid)
    assert.equal(back.env.HOME, owner.env.HOME)
    assert.notEqual(back.pid, guest.pid)
    assert.equal(children.length, 4)
  })
})

test('OpenCode restarts when the session hides other skills, and only then', async () => {
  await withShim('opencode', async ({ call }) => {
    const load = (hidden) => {
      const params = session('Be Nuphos.')
      const env = { ...params._meta[SESSION_META].env, NUPHOS_HIDDEN_SKILLS: hidden }
      return call('session/load', {
        ...params,
        sessionId: 's1',
        _meta: { [SESSION_META]: { ...params._meta[SESSION_META], env } },
      })
    }
    await call('initialize', { protocolVersion: 1 })
    const first = (await load('aws')).result.seen
    const again = (await load('aws')).result.seen
    const other = (await load('jira')).result.seen
    const denied = (seen) => JSON.parse(seen.env.OPENCODE_CONFIG_CONTENT ?? '{}').permission?.skill

    assert.deepEqual(denied(first), { aws: 'deny' })
    assert.deepEqual(denied(other), { jira: 'deny' })
    assert.equal(again.pid, first.pid)
    assert.notEqual(other.pid, first.pid)
  })
})

test('OpenCode denies shell commands and asks before edits and web fetches, with or without hidden skills', async () => {
  await withShim('opencode', async ({ call }) => {
    const load = (hidden) => {
      const params = session('Be Nuphos.')
      const env = { ...params._meta[SESSION_META].env, NUPHOS_HIDDEN_SKILLS: hidden }
      return call('session/load', {
        ...params,
        sessionId: 's1',
        _meta: { [SESSION_META]: { ...params._meta[SESSION_META], env } },
      })
    }
    await call('initialize', { protocolVersion: 1 })
    for (const hidden of ['', 'aws']) {
      const { seen } = (await load(hidden)).result
      const permission = JSON.parse(seen.env.OPENCODE_CONFIG_CONTENT ?? '{}').permission ?? {}

      for (const tool of ['bash', 'shell'])
        assert.equal(permission[tool], 'deny', `${tool} with hidden skills '${hidden}'`)
      for (const tool of ['edit', 'webfetch', 'nuphos-tools_*', 'nuphos-credentials_*'])
        assert.equal(permission[tool], 'ask', `${tool} with hidden skills '${hidden}'`)
      assert.equal(permission['nuphos-tools_memory_get'], 'allow')
    }
  })
})

test('opencode shares only its own data directory with the runtime home', async () => {
  await withShim('opencode', async ({ call, children, home }) => {
    await call('initialize', { protocolVersion: 1 })
    const { seen } = (await call('session/new', session('Be Nuphos.'))).result

    assert.deepEqual(children[1].command.slice(0, 5), [
      'opencode',
      'acp',
      '--hostname',
      '127.0.0.1',
      '--port',
    ])
    assert.ok(Number(children[1].command[5]) > 0)
    assert.match(seen.env.HOME, /\.mexerica\/session-homes\/[0-9a-f]{64}$/)
    // The rest of XDG_DATA_HOME stays the conversation's own.
    assert.equal(seen.env.XDG_DATA_HOME, join(seen.env.HOME, '.local', 'share'))
    assert.equal(
      await realpath(join(seen.env.XDG_DATA_HOME, 'opencode')),
      await realpath(join(home, '.local', 'share', 'opencode')),
    )
    // Mexerica: its configuration is a private copy of the runtime's provider settings
    // (mexerica/opencode-config-home.mjs).
    assert.notEqual(seen.env.XDG_CONFIG_HOME, join(seen.env.HOME, '.config'))
    assert.deepEqual(await readdir(join(seen.env.XDG_CONFIG_HOME, 'opencode')), [
      'node_modules',
      'opencode.json',
      'package-lock.json',
    ])
    assert.equal(seen.env.OPENCODE_DISABLE_AUTOUPDATE, '1')
    assert.equal(seen.params._meta.rules, undefined)
  })
})

test('cursor runs a trusted `cursor-agent acp` with its file login shared from the runtime home', async () => {
  await withShim('cursor', async ({ call, children, home }) => {
    await call('initialize', { protocolVersion: 1 })
    const { seen } = (await call('session/new', session('Be Nuphos.'))).result

    assert.deepEqual(children[1].command, [
      'cursor-agent',
      '--trust',
      '--disable-project-configs',
      'acp',
    ])
    assert.match(seen.env.HOME, /\.mexerica\/session-homes\/[0-9a-f]{64}$/)
    assert.equal(seen.env.AGENT_CLI_CREDENTIAL_STORE, 'file')
    // Its login and settings: ~/.cursor on macOS, ~/.config/cursor elsewhere.
    for (const dir of ['.cursor', join('.config', 'cursor')])
      assert.equal(await realpath(join(seen.env.HOME, dir)), await realpath(join(home, dir)))
    // No system prompt over ACP: the instructions lead the first prompt.
    assert.equal(seen.params._meta?.rules, undefined)
    const prompt = (
      await call('session/prompt', { sessionId: 's1', prompt: [{ type: 'text', text: 'hi' }] })
    ).result.seen.params.prompt
    assert.match(prompt[0].text, /<nuphos-instructions>\nBe Nuphos\.\n/u)
    assert.equal(prompt[1].text, 'hi')
  })
})

test("custom runs the owner's program with its arguments, and the instructions lead the first prompt", async () => {
  const runtimeEnv = {
    NUPHOS_AGENT_EXECUTABLE: '/opt/my-agent/bin/agent',
    NUPHOS_AGENT_ARGS: JSON.stringify(['--acp', '--profile', 'work space']),
  }

  await withShim(
    'custom',
    async ({ call, children }) => {
      await call('initialize', { protocolVersion: 1 })
      const { seen } = (await call('session/new', session('Be Nuphos.'))).result

      assert.deepEqual(children[1].command, [
        '/opt/my-agent/bin/agent',
        '--acp',
        '--profile',
        'work space',
      ])
      assert.equal(seen.params._meta?.rules, undefined)
      const prompt = (
        await call('session/prompt', { sessionId: 's1', prompt: [{ type: 'text', text: 'hi' }] })
      ).result.seen.params.prompt
      assert.match(prompt[0].text, /<nuphos-instructions>\nBe Nuphos\.\n/u)
      assert.equal(prompt[1].text, 'hi')
    },
    undefined,
    undefined,
    { runtimeEnv },
  )
})

test('custom ignores arguments that are not a JSON array of strings', async () => {
  await withShim(
    'custom',
    async ({ call, children }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session('Be Nuphos.'))

      assert.deepEqual(children[1].command, ['/opt/my-agent/bin/agent'])
    },
    undefined,
    undefined,
    { runtimeEnv: { NUPHOS_AGENT_EXECUTABLE: '/opt/my-agent/bin/agent', NUPHOS_AGENT_ARGS: '{' } },
  )
})

test('codebuddy runs `codebuddy --acp` with its login file shared from the runtime home', async () => {
  await withShim('codebuddy', async ({ call, children, home }) => {
    await call('initialize', { protocolVersion: 1 })
    const { seen } = (await call('session/new', session('Be Nuphos.'))).result

    assert.deepEqual(children[1].command, ['codebuddy', '--acp'])
    assert.match(seen.env.HOME, /\.mexerica\/session-homes\/[0-9a-f]{64}$/)
    const auth = join(
      process.platform === 'darwin'
        ? join('Library', 'Application Support')
        : join('.local', 'share'),
      'CodeBuddyExtension',
      'Data',
      'Public',
      'auth',
    )
    assert.equal(await realpath(join(seen.env.HOME, auth)), await realpath(join(home, auth)))
    // No system prompt over ACP: the instructions lead the first prompt.
    assert.equal(seen.params._meta?.rules, undefined)
    const prompt = (
      await call('session/prompt', { sessionId: 's1', prompt: [{ type: 'text', text: 'hi' }] })
    ).result.seen.params.prompt
    assert.match(prompt[0].text, /<nuphos-instructions>\nBe Nuphos\.\n/u)
    assert.equal(prompt[1].text, 'hi')
  })
})

test('a cursor agent OpenAB warmed takes the session in place of a restart (#5158)', async () => {
  await withShim(
    'cursor',
    async ({ call, children, home }) => {
      await call('initialize', { protocolVersion: 1 })
      const params = session('Be Nuphos.')
      const reply = await call('session/new', {
        ...params,
        cwd: process.cwd(),
        _meta: { ...params._meta, [SPAWN_ENV_META]: { OPENAB_CREDENTIALS_DIR: '/credentials' } },
      })
      const { seen } = reply.result

      // The throwaway session warmed it; the client gets the next one, from the same process.
      assert.equal(reply.result.sessionId, 's2')
      assert.equal(children.length, 1)
      assert.match(seen.env.HOME, /\.mexerica\/session-homes\/[0-9a-f]{64}$/)
      assert.equal(seen.env.NUPHOS_TOKEN, 'token')
      assert.equal(seen.env.OPENAB_CREDENTIALS_DIR, '/credentials')
      assert.equal(seen.cwd, process.cwd())
      // The preload leaves nothing behind for the commands the agent runs.
      assert.equal(seen.env.NODE_OPTIONS, undefined)
      assert.equal(seen.env.NUPHOS_ADOPT_FD, undefined)
      assert.equal(seen.params._meta[SPAWN_ENV_META], undefined)
    },
    FAKE_AGENT,
    undefined,
    { runtimeEnv: { NUPHOS_PREWARM: '1' }, platform: 'linux' },
  )
})

test('a warmed cursor agent takes the spawn env of a session without its own home', async () => {
  await withShim(
    'cursor',
    async ({ call, children }) => {
      await call('initialize', { protocolVersion: 1 })
      const { seen } = (
        await call('session/new', {
          cwd: process.cwd(),
          mcpServers: [],
          _meta: { [SPAWN_ENV_META]: { OPENAB_CREDENTIALS_DIR: '/credentials' } },
        })
      ).result

      assert.equal(children.length, 1)
      assert.equal(seen.env.OPENAB_CREDENTIALS_DIR, '/credentials')
    },
    FAKE_AGENT,
    undefined,
    { runtimeEnv: { NUPHOS_PREWARM: '1' }, platform: 'linux' },
  )
})

test('a warmed cursor agent that cannot take the session is restarted under it', async () => {
  await withShim(
    'cursor',
    async ({ call, children }) => {
      await call('initialize', { protocolVersion: 1 })
      // The handoff channel breaks as the shim writes to it.
      const channel = children[0].child.stdio[3]
      channel.write = () => channel.destroy()
      const params = { ...session('Be Nuphos.'), cwd: process.cwd() }
      const { seen } = (await call('session/new', params)).result

      assert.equal(children.length, 2)
      assert.match(seen.env.HOME, /\.mexerica\/session-homes\/[0-9a-f]{64}$/)
      assert.equal(seen.env.NODE_OPTIONS, undefined)
    },
    FAKE_AGENT,
    undefined,
    { runtimeEnv: { NUPHOS_PREWARM: '1' }, platform: 'linux' },
  )
})

for (const platform of ['linux', 'win32'])
  test(`a cursor agent started ahead does not serve another folder, which it was not told to trust (${platform})`, async () => {
    await withShim(
      'cursor',
      async ({ call, children, home }) => {
        await call('initialize', { protocolVersion: 1 })
        const params = { ...session('Be Nuphos.'), cwd: home }
        const { seen } = (await call('session/new', params)).result

        assert.equal(children.length, 2)
        assert.equal(seen.cwd, await realpath(home))
      },
      FAKE_AGENT,
      undefined,
      { runtimeEnv: { NUPHOS_PREWARM: '1' }, platform },
    )
  })

test(
  'a cursor release without --disable-project-configs gets neither trust flag',
  { skip: process.platform === 'win32' },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'nuphos-cursor-version-'))
    try {
      for (const [version, flags] of [
        ['2026.05.05-abc', []],
        ['2026.05.16-abc', ['--trust', '--disable-project-configs']],
      ]) {
        const cli = join(dir, version)
        fs.writeFileSync(cli, `#!/bin/sh\necho ${version}\n`, { mode: 0o755 })
        await withShim(
          'cursor',
          async ({ call, children }) => {
            await call('initialize', { protocolVersion: 1 })
            assert.deepEqual(children[0].command, [cli, ...flags, 'acp'])
          },
          FAKE_AGENT,
          undefined,
          { runtimeEnv: { NUPHOS_AGENT_EXECUTABLE: cli } },
        )
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  },
)

test('a link the OS refuses never fails the turn, and Windows gets a junction', async () => {
  // Windows refuses a symlink to a user without Developer Mode or an administrator.
  const links = []
  const refused = mock.method(fs, 'symlinkSync', (...args) => {
    links.push(args)
    throw Object.assign(new Error('EPERM: operation not permitted, symlink'), { code: 'EPERM' })
  })
  syncBuiltinESMExports()
  try {
    await withShim('opencode', async ({ call }) => {
      await call('initialize', { protocolVersion: 1 })
      const reply = await Promise.race([
        call('session/new', session('Be Nuphos.')),
        new Promise((resolve) => setTimeout(() => resolve({ timedOut: true }), 5000)),
      ])

      assert.match(reply.result?.seen?.env.HOME ?? '', /\.mexerica\/session-homes\/[0-9a-f]{64}$/)
      // OpenCode's data link, Gradle's caches, pnpm's nine metadata directories, and (Mexerica)
      // the session's own pnpm settings in OpenCode's private configuration home.
      assert.equal(links.length, 12)
      // Node makes a junction from this on Windows and ignores it elsewhere.
      for (const args of links) assert.equal(args[2], 'junction')
    })
  } finally {
    refused.mock.restore()
    syncBuiltinESMExports()
  }
})

// Like DeepSeek Harness: resumes sessions, but has no session/load.
const RESUMING_AGENT = `
const rl = require('node:readline').createInterface({ input: process.stdin })
rl.on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  const result = m.method === 'initialize'
    ? { protocolVersion: 1, agentCapabilities: { sessionCapabilities: { resume: {} } }, authMethods: [] }
    : { method: m.method, sessionId: m.params?.sessionId, dshHome: process.env.DSH_HOME }
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }) + '\\n')
})
`

test('dsh keeps its home in the runtime home and resumes the sessions OpenAB loads', async () => {
  await withShim(
    'dsh',
    async ({ call, children, home }) => {
      const init = await call('initialize', { protocolVersion: 1 })
      // OpenAB restores only agents that advertise load.
      assert.equal(init.result.agentCapabilities.loadSession, true)
      assert.deepEqual(init.result.agentCapabilities.sessionCapabilities, { resume: {} })

      const reply = await call('session/load', { ...session('Be Nuphos.'), sessionId: 's1' })
      assert.deepEqual(children[1].command, ['dsh', '--profile', 'acp'])
      assert.equal(reply.result.method, 'session/resume')
      assert.equal(reply.result.sessionId, 's1')
      assert.equal(reply.result.dshHome, join(home, '.dsh'))
    },
    RESUMING_AGENT,
  )
})

// Like DeepSeek Harness, groups its models by provider, as ACP allows a select to.
const GROUPING_AGENT = `
const rl = require('node:readline').createInterface({ input: process.stdin })
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
let model = 'ds/flash'
const configOptions = () => [{ id: 'model', name: 'Model', category: 'model', type: 'select',
  currentValue: model, options: [
    { group: 'ds', name: 'DeepSeek', options: [{ value: 'ds/flash', name: 'Flash' }] },
    { group: 'go', name: 'OpenCode Go', options: [{ value: 'go/glm', name: 'GLM' }] }] }]
rl.on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  if (m.method === 'session/set_config_option') {
    model = m.params.value
    send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's1',
      update: { sessionUpdate: 'config_option_update', configOptions: configOptions() } } })
    return send({ jsonrpc: '2.0', id: m.id, result: { configOptions: configOptions() } })
  }
  send({ jsonrpc: '2.0', id: m.id, result: m.method === 'session/new' ? { sessionId: 's1', configOptions: configOptions() } : {} })
})
`

test('grouped choices reach OpenAB as one list, and a stored pick among them is applied', async () => {
  await withShim(
    'dsh',
    async ({ call, notifications }) => {
      await call('initialize', { protocolVersion: 1 })
      const reply = await call('session/new', {
        ...session('Be Nuphos.'),
        _meta: { 'ai.nuphos/runtimeDefaults': { model: 'go/glm' } },
      })
      const [model] = reply.result.configOptions
      assert.deepEqual(model.options, [
        { value: 'ds/flash', name: 'Flash' },
        { value: 'go/glm', name: 'GLM' },
      ])
      assert.equal(model.currentValue, 'go/glm')

      const changed = await call('session/set_config_option', {
        sessionId: 's1',
        configId: 'model',
        value: 'ds/flash',
      })
      assert.equal(changed.result.configOptions[0].options.length, 2)
      const update = notifications.findLast(
        (n) => n.params?.update?.sessionUpdate === 'config_option_update',
      )
      assert.equal(update.params.update.configOptions[0].options.length, 2)
    },
    GROUPING_AGENT,
  )
})

// Like OpenCode, replays a loaded session's history before answering session/load.
const REPLAYING_AGENT = `
const rl = require('node:readline').createInterface({ input: process.stdin })
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
rl.on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  if (m.method === 'session/load')
    send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's1',
      update: { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'old' } } } })
  send({ jsonrpc: '2.0', id: m.id, result: {} })
})
`

test('history replayed while a session loads does not open a turn', async () => {
  await withShim(
    'opencode',
    async ({ call, notifications }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/load', { ...session('Be Nuphos.'), sessionId: 's1' })

      assert.ok(notifications.some((m) => m.params?.update?.content?.text === 'old'))
      assert.ok(!notifications.some((m) => m.params?.update?._meta?.['ai.nuphos/sessionState']))
    },
    REPLAYING_AGENT,
  )
})

test('only a managed Antigravity home refuses schedule and preserves existing hooks', async () => {
  const home = await mkdtemp(join(tmpdir(), 'agy-'))
  try {
    const config = join(home, '.gemini', 'config')
    const file = join(config, 'hooks.json')
    const answer = join(config, 'mexerica-schedule.json')
    const env = { HOME: home, NUPHOS_AGENT_HOME: home }
    const open = () => agentEnv('antigravity', undefined, env)
    open()
    assert.equal(fs.existsSync(config), false)
    env.MEXERICA_SESSION_HOMES_ROOT = join(home, '.mexerica', 'session-homes')
    fs.mkdirSync(config, { recursive: true })
    const other = { PostToolUse: [{ matcher: 'run_command', hooks: [] }] }
    fs.writeFileSync(file, JSON.stringify({ other }))
    open()
    const saved = fs.readFileSync(file, 'utf8')
    const { 'mexerica-schedule': rule, ...rest } = JSON.parse(saved)
    assert.deepEqual(rest, { other })
    assert.deepEqual(Object.keys(rule), ['PreToolUse'])
    assert.equal(rule.PreToolUse.length, 1)
    const [entry] = rule.PreToolUse
    assert.equal(entry.matcher, 'schedule')
    const decision = JSON.parse(execSync(entry.hooks[0].command, { cwd: config, encoding: 'utf8' }))
    assert.equal(decision.decision, 'deny')
    fs.unlinkSync(answer)
    open()
    assert.equal(fs.readFileSync(file, 'utf8'), saved)
    assert.deepEqual(JSON.parse(fs.readFileSync(answer)), decision)
    if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o077, 0)
    for (const bad of ['{', 'null', '[]', '{"mexerica-schedule":{}}']) {
      fs.writeFileSync(file, bad)
      open()
      assert.equal(fs.readFileSync(file, 'utf8'), bad)
    }
    fs.unlinkSync(file)
    fs.unlinkSync(answer)
    fs.rmdirSync(config)
    const personal = join(home, 'personal')
    fs.mkdirSync(personal)
    fs.symlinkSync(personal, config, 'junction')
    open()
    assert.deepEqual(fs.readdirSync(personal), [])
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('antigravity takes the instructions on the first prompt only', async () => {
  await withShim('antigravity', async ({ call, children, home }) => {
    await call('initialize', { protocolVersion: 1 })
    const reply = await call('session/new', session('Be Nuphos.'))
    assert.deepEqual(children[1].command, [
      'agy',
      'acp',
      '--process-per-session',
      '--gemini-dir',
      join(home, '.gemini'),
    ])
    assert.equal(reply.result.seen.env.NUPHOS_AGENT_HOME, home)
    assert.equal(reply.result.seen.params._meta.rules, undefined)

    const first = await call('session/prompt', {
      sessionId: 's1',
      prompt: [{ type: 'text', text: 'hi' }],
    })
    assert.deepEqual(first.result.seen.params.prompt, [
      { type: 'text', text: '<nuphos-instructions>\nBe Nuphos.\n</nuphos-instructions>' },
      { type: 'text', text: 'hi' },
    ])
    const second = await call('session/prompt', {
      sessionId: 's1',
      prompt: [{ type: 'text', text: 'again' }],
    })
    assert.deepEqual(second.result.seen.params.prompt, [{ type: 'text', text: 'again' }])
  })
})

test('antigravity takes refreshed instructions after a load or resume', async () => {
  const prompt = (call, text) =>
    call('session/prompt', { sessionId: 's1', prompt: [{ type: 'text', text }] })
  const block = (text) => ({
    type: 'text',
    text: `<nuphos-instructions>\n${text}\n</nuphos-instructions>`,
  })

  // Same process: new with A, then load with B.
  await withShim('antigravity', async ({ call }) => {
    await call('initialize', { protocolVersion: 1 })
    await call('session/new', session('A'))
    await prompt(call, 'hi')
    await call('session/load', { ...session('B'), sessionId: 's1' })
    const next = await prompt(call, 'again')
    assert.deepEqual(next.result.seen.params.prompt, [block('B'), { type: 'text', text: 'again' }])
  })

  // Fresh process restoring an existing session.
  await withShim('antigravity', async ({ call }) => {
    await call('initialize', { protocolVersion: 1 })
    await call('session/resume', { ...session('C'), sessionId: 's1' })
    const first = await prompt(call, 'back')
    assert.deepEqual(first.result.seen.params.prompt, [block('C'), { type: 'text', text: 'back' }])
  })
})

test('a session without Nuphos context keeps the first agent', async () => {
  await withShim('grok', async ({ call, children }) => {
    await call('initialize', { protocolVersion: 1 })
    await call('session/new', { cwd: '/workspace', mcpServers: [] })
    assert.equal(children.length, 1)
  })
})

// Grok: every turn ends with its own `turn_completed`; a scheduled wakeup runs a
// turn after the prompt has answered, opening with a user message of its own.
const GROK_TURNS = `
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
const update = (sessionUpdate, extra = {}) =>
  send({ jsonrpc: '2.0', method: sessionUpdate === 'turn_completed' ? '_x.ai/session/update' : 'session/update',
    params: { sessionId: 's1', update: { sessionUpdate, ...extra } } })
const text = { content: { type: 'text', text: 'x' } }
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.method === 'session/prompt') {
    update('user_message_chunk', text)
    update('agent_message_chunk', text)
    update('turn_completed', { prompt_id: m.params._meta?.promptId })
    // As Grok does: the wakeup starts before the prompt's answer is written.
    update('user_message_chunk', text)
    update('agent_message_chunk', { content: { type: 'text', text: 'hi' } })
    send({ jsonrpc: '2.0', id: m.id, result: { stopReason: 'end_turn' } })
    setTimeout(() => update('turn_completed', { prompt_id: 'subagent-completed-1' }), 20)
  } else if (m.id !== undefined) {
    send({ jsonrpc: '2.0', id: m.id, result: m.method === 'session/new' ? { sessionId: 's1', configOptions: [] } : {} })
  }
})
`

test('a turn grok starts on its own ends with the marker the backend reads', async () => {
  await withShim(
    'grok',
    async ({ call, notifications, outputs }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session('Be Nuphos.'))
      const answerId = 3
      await call('session/prompt', { sessionId: 's1', prompt: [{ type: 'text', text: 'hi' }] })
      await new Promise((resolve) => setTimeout(resolve, 200))

      const states = (m) => m.params?.update?._meta?.['ai.nuphos/sessionState']?.state
      // The prompt's turn, then the wakeup's: each opens active and closes idle
      // before its prompt settles, and the wakeup's message sits inside its own.
      const order = outputs
        .map((m) => (m.id === answerId ? 'answer' : (states(m) ?? m.params?.update?.content?.text)))
        .filter((step) => ['answer', 'active', 'idle', 'hi'].includes(step))
      assert.deepEqual(order, ['active', 'idle', 'answer', 'active', 'hi', 'idle'])
    },
    GROK_TURNS,
  )
})

// Grok queues a prompt behind a turn it started itself (a background task
// finishing), so that turn's `turn_completed` arrives while the prompt waits.
const GROK_QUEUED_PROMPT = `
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
const update = (sessionUpdate, extra = {}) =>
  send({ jsonrpc: '2.0', method: sessionUpdate === 'turn_completed' ? '_x.ai/session/update' : 'session/update',
    params: { sessionId: 's1', update: { sessionUpdate, ...extra } } })
let prompt
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.method === 'session/prompt') {
    prompt = m
    update('turn_completed', { prompt_id: 'task-completed-1' })
    send({ jsonrpc: '2.0', id: 'ask', method: 'session/request_permission', params: {
      sessionId: 's1', toolCall: { toolCallId: 't1' }, options: [] } })
  } else if (m.id === 'ask') {
    update('turn_completed', { prompt_id: prompt.params._meta?.promptId })
    send({ jsonrpc: '2.0', id: prompt.id, result: { stopReason: 'end_turn' } })
  } else if (m.id !== undefined) {
    send({ jsonrpc: '2.0', id: m.id, result: m.method === 'session/new' ? { sessionId: 's1', configOptions: [] } : {} })
  }
})
`

test('another grok turn ending does not hold back the prompt that is waiting', async () => {
  await withShim(
    'grok',
    async ({ call, input, outputs }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session(''))
      const answer = call('session/prompt', {
        sessionId: 's1',
        prompt: [{ type: 'text', text: 'hi' }],
      })
      await new Promise((resolve) => setTimeout(resolve, 500))

      const ask = outputs.find((m) => m.method === 'session/request_permission')
      assert.ok(ask, 'the permission request never reached the client')
      input.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: ask.id, result: { outcome: { outcome: 'cancelled' } } })}\n`,
      )
      assert.equal((await answer).result.stopReason, 'end_turn')
    },
    GROK_QUEUED_PROMPT,
  )
})

// Prompt A, then B at once, then C: B is answered while A's hold is still open.
const GROK_THREE_PROMPTS = `
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
const update = (sessionUpdate, extra = {}) =>
  send({ jsonrpc: '2.0', method: sessionUpdate === 'turn_completed' ? '_x.ai/session/update' : 'session/update',
    params: { sessionId: 's1', update: { sessionUpdate, ...extra } } })
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.method === 'session/prompt') {
    const text = m.params.prompt.at(-1).text
    if (text === 'C')
      return setTimeout(() => send({ jsonrpc: '2.0', id: 'ask', method: 'session/request_permission', params: {
        sessionId: 's1', toolCall: { toolCallId: 't1' }, options: [] } }), 300)
    update('agent_message_chunk', { content: { type: 'text', text } })
    // B takes long enough for its answer to settle well after A's.
    setTimeout(() => {
      update('turn_completed', { prompt_id: m.params._meta?.promptId })
      send({ jsonrpc: '2.0', id: m.id, result: { stopReason: 'end_turn' } })
    }, text === 'B' ? 200 : 0)
  } else if (m.id !== undefined) {
    send({ jsonrpc: '2.0', id: m.id, result: m.method === 'session/new' ? { sessionId: 's1', configOptions: [] } : {} })
  }
})
`

test('a hold left by one grok prompt does not catch the ones after it', async () => {
  await withShim(
    'grok',
    async ({ call, outputs }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session(''))
      const prompt = (text) =>
        call('session/prompt', { sessionId: 's1', prompt: [{ type: 'text', text }] })
      await prompt('A')
      const second = await prompt('B')
      const at = outputs.indexOf(second)
      assert.ok(
        outputs.slice(0, at).some((m) => m.params?.update?.content?.text === 'B'),
        "B's text arrived after its answer",
      )
      prompt('C')
      await new Promise((resolve) => setTimeout(resolve, 1000))
      assert.ok(
        outputs.some((m) => m.method === 'session/request_permission'),
        'the permission request never reached the client',
      )
    },
    GROK_THREE_PROMPTS,
    undefined,
    { settleMs: 400 },
  )
})

// Like Google's ACP server, answers a prompt only after a delay, and reports
// whether another prompt reached it in the meantime.
const SLOW_AGENT = `
let busy = false
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  const reply = (result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }) + '\\n')
  if (m.method !== 'session/prompt')
    return reply(m.method === 'session/new' ? { sessionId: 's1', configOptions: [] } : {})
  const overlapped = busy
  busy = true
  setTimeout(() => { busy = false; reply({ stopReason: 'end_turn', overlapped, text: m.params.prompt.at(-1).text }) }, 50)
})
`

test('antigravity takes one prompt at a time per session', async () => {
  await withShim(
    'antigravity',
    async ({ call }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session(''))
      const prompt = (text) =>
        call('session/prompt', { sessionId: 's1', prompt: [{ type: 'text', text }] })
      const [first, second] = await Promise.all([prompt('one'), prompt('two')])
      assert.deepEqual(
        [first.result, second.result].map(({ overlapped, text }) => ({ overlapped, text })),
        [
          { overlapped: false, text: 'one' },
          { overlapped: false, text: 'two' },
        ],
      )
    },
    SLOW_AGENT,
  )
})

// Writes the transcript `agy` keeps, then never answers the prompt until it is cancelled.
const EMPTY_REPLIES_AGENT = `
const fs = require('node:fs')
const { join } = require('node:path')
const logs = join(process.env.NUPHOS_AGENT_HOME, '.gemini', 'antigravity-cli', 'brain', 's1', '.system_generated', 'logs')
const reply = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n')
let open
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.method === 'session/cancel') return reply(open, { stopReason: 'cancelled' })
  if (m.method !== 'session/prompt') return reply(m.id, { sessionId: 's1', configOptions: [] })
  open = m.id
  fs.mkdirSync(logs, { recursive: true })
  const steps = JSON.parse(m.params.prompt.at(-1).text)
  fs.appendFileSync(join(logs, 'transcript.jsonl'), steps.map((step) => JSON.stringify(step) + '\\n').join(''))
  if (steps.at(-1).content) reply(m.id, { stopReason: 'end_turn' })
  else setTimeout(() => reply(m.id, { stopReason: 'end_turn' }), 600)
})
`

test('antigravity ends a turn whose model only sends empty replies', async () => {
  await withShim(
    'antigravity',
    async ({ call }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session(''))
      const prompt = (...steps) =>
        call('session/prompt', {
          sessionId: 's1',
          prompt: [
            { type: 'text', text: JSON.stringify([{ type: 'USER_INPUT' }, ...steps.flat()]) },
          ],
        })
      const empty = (count) =>
        Array.from({ length: count }, () => [
          { type: 'PLANNER_RESPONSE', thinking: 'Considering the request.' },
          {
            type: 'ERROR_MESSAGE',
            error:
              'model output error: model output must contain either output text or tool calls, these cannot both be empty, please try again',
          },
        ]).flat()

      assert.deepEqual((await prompt(empty(5))).error, {
        code: -32603,
        message:
          'Internal error: The model sent 5 empty replies in a row. Try again, or switch to another model.',
      })
      // The last turn's empty replies, fewer of them, and ones it got past do not end a turn.
      const calls = { type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'run_command' }] }
      for (const steps of [[], empty(4), [...empty(5), calls], [...empty(4), calls, ...empty(4)]])
        assert.equal((await prompt(steps)).result?.stopReason, 'end_turn')
    },
    EMPTY_REPLIES_AGENT,
  )
})

test('antigravity signals idle before answering a prompt', async () => {
  await withShim(
    'antigravity',
    async ({ call, outputs }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session(''))
      const answerId = 3
      await call('session/prompt', { sessionId: 's1', prompt: [{ type: 'text', text: 'hi' }] })

      const states = (m) => m.params?.update?._meta?.['ai.nuphos/sessionState']?.state
      const order = outputs
        .map((m) => (m.id === answerId ? 'answer' : states(m)))
        .filter((step) => ['answer', 'active', 'idle'].includes(step))
      // Idle precedes the prompt response so OpenAB clears request_pending with
      // provider state already idle instead of leaving a post-response active window.
      assert.deepEqual(order, ['active', 'idle', 'answer'])
    },
    SLOW_AGENT,
  )
})

test('antigravity ignores out-of-prompt turn openers instead of wedging active', async () => {
  const STRAY_UPDATE_AGENT = `
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  if (m.method === 'session/new')
    return send({ jsonrpc: '2.0', id: m.id, result: { sessionId: 's1', configOptions: [] } })
  if (m.method === 'session/prompt') {
    send({ jsonrpc: '2.0', id: m.id, result: { stopReason: 'end_turn' } })
    setTimeout(() => {
      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: 's1',
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'late' } },
        },
      })
    }, 20)
    return
  }
  send({ jsonrpc: '2.0', id: m.id, result: {} })
})
`
  await withShim(
    'antigravity',
    async ({ call, outputs }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session(''))
      await call('session/prompt', { sessionId: 's1', prompt: [{ type: 'text', text: 'hi' }] })
      await new Promise((resolve) => setTimeout(resolve, 100))

      const states = (m) => m.params?.update?._meta?.['ai.nuphos/sessionState']?.state
      const transitions = outputs.map(states).filter(Boolean)
      // A late update after the turn must not re-enter an uncloseable active state
      // on providers that do not emit turn_completed.
      assert.deepEqual(transitions, ['active', 'idle'])
      assert.ok(outputs.some((m) => m.params?.update?.content?.text === 'late'))
    },
    STRAY_UPDATE_AGENT,
  )
})

// Antigravity native ACP steering: an overlapping session/prompt supersedes the
// in-flight prompt immediately and takes over finishing the turn.
const STEERABLE_AGY_AGENT = `
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
let active = null
let timer = null
const seen = []
const finish = () => {
  if (!active) return
  const current = active
  active = null
  timer = null
  send({
    jsonrpc: '2.0',
    method: 'session/update',
    params: {
      sessionId: 's1',
      update: {
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: seen.join(' -> ') },
      },
    },
  })
  send({
    jsonrpc: '2.0',
    id: current.id,
    result: {
      stopReason: 'end_turn',
      usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
    },
  })
}
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  if (m.method === 'session/new')
    return send({ jsonrpc: '2.0', id: m.id, result: { sessionId: 's1', configOptions: [] } })
  if (m.method === 'session/prompt') {
    const text = m.params.prompt.map((b) => b.text).join('')
    if (text === 'REJECT_STEER')
      return send({ jsonrpc: '2.0', id: m.id, error: { code: -32000, message: 'steer rejected' } })
    seen.push(text)
    if (active) {
      const prev = active
      clearTimeout(timer)
      send({
        jsonrpc: '2.0',
        id: prev.id,
        result: {
          stopReason: 'end_turn',
          usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120 },
        },
      })
    }
    active = { id: m.id, text }
    // Long enough for a steer to arrive on a loaded machine before the turn ends by itself.
    timer = setTimeout(finish, 1000)
    return
  }
  send({ jsonrpc: '2.0', id: m.id, result: {} })
})
`

test('antigravity advertises steering support and injects _session/steering via overlapping prompt', async () => {
  await withShim(
    'antigravity',
    async ({ call, outputs }) => {
      const init = await call('initialize', { protocolVersion: 1 })
      assert.equal(init.result?._meta?.steering?.supported, true)

      await call('session/new', session(''))
      const promptId = 3
      let promptSettled = false
      const prompt = call('session/prompt', {
        sessionId: 's1',
        prompt: [{ type: 'text', text: 'first' }],
      }).then((reply) => {
        promptSettled = true
        return reply
      })
      await new Promise((resolve) => setTimeout(resolve, 15))
      const steer = await call('_session/steering', {
        sessionId: 's1',
        prompt: [{ type: 'text', text: 'redirect' }],
        _meta: { steering: { idleBehavior: 'promptRequired' } },
      })
      assert.deepEqual(steer.result, { outcome: 'injected' })
      // The superseded prompt response must NOT settle OpenAB's original prompt yet.
      assert.equal(promptSettled, false)

      const reply = await prompt
      assert.equal(reply.id, promptId)
      assert.equal(reply.result?.stopReason, 'end_turn')
      assert.deepEqual(reply.result?.usage, {
        inputTokens: 110,
        outputTokens: 25,
        totalTokens: 135,
      })

      const chunks = outputs
        .filter((m) => m.params?.update?.sessionUpdate === 'agent_message_chunk')
        .map((m) => m.params.update.content.text)
      assert.deepEqual(chunks, ['first -> redirect'])

      const states = (m) => m.params?.update?._meta?.['ai.nuphos/sessionState']?.state
      const order = outputs
        .map((m) => (m.id === promptId ? 'answer' : states(m)))
        .filter((step) => ['answer', 'active', 'idle'].includes(step))
      assert.deepEqual(order, ['active', 'idle', 'answer'])
    },
    STEERABLE_AGY_AGENT,
  )
})

test('antigravity supports back-to-back steers in the same turn', async () => {
  await withShim(
    'antigravity',
    async ({ call, outputs }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session(''))
      const prompt = call('session/prompt', {
        sessionId: 's1',
        prompt: [{ type: 'text', text: 'initial' }],
      })
      await new Promise((resolve) => setTimeout(resolve, 15))
      const steer1 = await call('_session/steering', {
        sessionId: 's1',
        prompt: [{ type: 'text', text: 'steer-1' }],
      })
      assert.deepEqual(steer1.result, { outcome: 'injected' })
      await new Promise((resolve) => setTimeout(resolve, 15))
      const steer2 = await call('_session/steering', {
        sessionId: 's1',
        prompt: [{ type: 'text', text: 'steer-2' }],
      })
      assert.deepEqual(steer2.result, { outcome: 'injected' })

      const reply = await prompt
      assert.equal(reply.result?.stopReason, 'end_turn')
      assert.deepEqual(reply.result?.usage, {
        inputTokens: 210,
        outputTokens: 45,
        totalTokens: 255,
      })
      const chunks = outputs
        .filter((m) => m.params?.update?.sessionUpdate === 'agent_message_chunk')
        .map((m) => m.params.update.content.text)
      assert.deepEqual(chunks, ['initial -> steer-1 -> steer-2'])
    },
    STEERABLE_AGY_AGENT,
  )
})

test('antigravity returns promptRequired when steering an idle session and validates params', async () => {
  await withShim(
    'antigravity',
    async ({ call, outputs }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session(''))

      const idle = await call('_session/steering', {
        sessionId: 's1',
        prompt: [{ type: 'text', text: 'too late' }],
      })
      assert.deepEqual(idle.result, { outcome: 'promptRequired', reason: 'noRunningTurn' })

      const invalid = await call('_session/steering', { sessionId: 's1', prompt: [] })
      assert.equal(invalid.error?.code, -32602)

      // Neither call should have started a turn on the agent.
      const states = outputs
        .map((m) => m.params?.update?._meta?.['ai.nuphos/sessionState']?.state)
        .filter(Boolean)
      assert.deepEqual(states, [])
    },
    STEERABLE_AGY_AGENT,
  )
})

test('antigravity restores the running turn when the agent rejects a steer prompt', async () => {
  await withShim(
    'antigravity',
    async ({ call, outputs }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session(''))
      const prompt = call('session/prompt', {
        sessionId: 's1',
        prompt: [{ type: 'text', text: 'keep-going' }],
      })
      await new Promise((resolve) => setTimeout(resolve, 15))
      const rejected = await call('_session/steering', {
        sessionId: 's1',
        prompt: [{ type: 'text', text: 'REJECT_STEER' }],
      })
      assert.equal(rejected.error?.code, -32000)
      assert.equal(rejected.error?.message, 'steer rejected')

      const reply = await prompt
      assert.equal(reply.result?.stopReason, 'end_turn')
      const chunks = outputs
        .filter((m) => m.params?.update?.sessionUpdate === 'agent_message_chunk')
        .map((m) => m.params.update.content.text)
      assert.deepEqual(chunks, ['keep-going'])
    },
    STEERABLE_AGY_AGENT,
  )
})

test('antigravity serializes concurrent rejected steers without failing the running turn', async () => {
  await withShim(
    'antigravity',
    async ({ call, outputs }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session(''))
      const promptId = 3
      const prompt = call('session/prompt', {
        sessionId: 's1',
        prompt: [{ type: 'text', text: 'initial' }],
      })
      await new Promise((resolve) => setTimeout(resolve, 15))
      const [steer1, steer2] = await Promise.all([
        call('_session/steering', {
          sessionId: 's1',
          prompt: [{ type: 'text', text: 'REJECT_STEER' }],
        }),
        call('_session/steering', {
          sessionId: 's1',
          prompt: [{ type: 'text', text: 'REJECT_STEER' }],
        }),
      ])
      assert.equal(steer1.error?.code, -32000)
      assert.equal(steer2.error?.code, -32000)

      const reply = await prompt
      assert.equal(reply.id, promptId)
      assert.equal(reply.result?.stopReason, 'end_turn')
      const chunks = outputs
        .filter((m) => m.params?.update?.sessionUpdate === 'agent_message_chunk')
        .map((m) => m.params.update.content.text)
      assert.deepEqual(chunks, ['initial'])

      const states = (m) => m.params?.update?._meta?.['ai.nuphos/sessionState']?.state
      const order = outputs
        .map((m) => (m.id === promptId ? 'answer' : states(m)))
        .filter((step) => ['answer', 'active', 'idle'].includes(step))
      assert.deepEqual(order, ['active', 'idle', 'answer'])
    },
    STEERABLE_AGY_AGENT,
  )
})

test('antigravity handles mixed concurrent steers when one is accepted and one is rejected', async () => {
  await withShim(
    'antigravity',
    async ({ call, outputs }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session(''))
      const prompt = call('session/prompt', {
        sessionId: 's1',
        prompt: [{ type: 'text', text: 'initial' }],
      })
      await new Promise((resolve) => setTimeout(resolve, 15))
      const [steer1, steer2] = await Promise.all([
        call('_session/steering', {
          sessionId: 's1',
          prompt: [{ type: 'text', text: 'steer-1' }],
        }),
        call('_session/steering', {
          sessionId: 's1',
          prompt: [{ type: 'text', text: 'REJECT_STEER' }],
        }),
      ])
      assert.deepEqual(steer1.result, { outcome: 'injected' })
      assert.equal(steer2.error?.code, -32000)

      const reply = await prompt
      assert.equal(reply.result?.stopReason, 'end_turn')
      assert.deepEqual(reply.result?.usage, {
        inputTokens: 110,
        outputTokens: 25,
        totalTokens: 135,
      })
      const chunks = outputs
        .filter((m) => m.params?.update?.sessionUpdate === 'agent_message_chunk')
        .map((m) => m.params.update.content.text)
      assert.deepEqual(chunks, ['initial -> steer-1'])
    },
    STEERABLE_AGY_AGENT,
  )
})

test('antigravity fails the client prompt id if the agent dies after steering', async () => {
  const KILLABLE_STEER_AGENT = `
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
let active = null
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  if (m.method === 'session/new')
    return send({ jsonrpc: '2.0', id: m.id, result: { sessionId: 's1', configOptions: [] } })
  if (m.method === 'session/prompt') {
    if (active) {
      send({ jsonrpc: '2.0', id: active.id, result: { stopReason: 'end_turn' } })
      setTimeout(() => process.kill(process.pid, 'SIGKILL'), 20)
    }
    active = { id: m.id }
    return
  }
  send({ jsonrpc: '2.0', id: m.id, result: {} })
})
`
  await withShim(
    'antigravity',
    async ({ call }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session(''))
      const promptId = 3
      const prompt = call('session/prompt', {
        sessionId: 's1',
        prompt: [{ type: 'text', text: 'initial' }],
      })
      await new Promise((resolve) => setTimeout(resolve, 15))
      const steer = await call('_session/steering', {
        sessionId: 's1',
        prompt: [{ type: 'text', text: 'redirect' }],
      })
      assert.deepEqual(steer.result, { outcome: 'injected' })

      const reply = await prompt
      assert.equal(reply.id, promptId)
      assert.match(
        reply.error?.message ?? '',
        /Antigravity stopped unexpectedly \(process terminated by signal SIGKILL\)/,
      )
    },
    KILLABLE_STEER_AGENT,
  )
})

test('antigravity handles session/cancel after steering without leaking superseded replies', async () => {
  const LATE_HANDOFF_AGENT = `
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
const prompts = []
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.method === 'session/cancel') {
    if (m.id !== undefined) send({ jsonrpc: '2.0', id: m.id, result: {} })
    const latest = prompts.pop()
    const earlier = prompts.pop()
    if (latest) send({ jsonrpc: '2.0', id: latest.id, result: { stopReason: 'cancelled' } })
    if (earlier)
      setTimeout(
        () => send({ jsonrpc: '2.0', id: earlier.id, result: { stopReason: 'cancelled' } }),
        20,
      )
    return
  }
  if (m.id === undefined) return
  if (m.method === 'session/new')
    return send({ jsonrpc: '2.0', id: m.id, result: { sessionId: 's1', configOptions: [] } })
  if (m.method === 'session/prompt') {
    prompts.push(m)
    return
  }
  send({ jsonrpc: '2.0', id: m.id, result: {} })
})
`
  await withShim(
    'antigravity',
    async ({ call, outputs }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session(''))
      const promptId = 3
      const prompt = call('session/prompt', {
        sessionId: 's1',
        prompt: [{ type: 'text', text: 'initial' }],
      })
      await new Promise((resolve) => setTimeout(resolve, 15))
      const steer = call('_session/steering', {
        sessionId: 's1',
        prompt: [{ type: 'text', text: 'redirect' }],
      })
      await new Promise((resolve) => setTimeout(resolve, 15))
      await call('session/cancel', { sessionId: 's1' })

      const [steerReply, promptReply] = await Promise.all([steer, prompt])
      assert.deepEqual(steerReply.result, { outcome: 'injected' })
      assert.equal(promptReply.id, promptId)
      assert.equal(promptReply.result?.stopReason, 'cancelled')
      await new Promise((resolve) => setTimeout(resolve, 50))
      assert.equal(
        outputs.filter((m) => m.id === promptId).length,
        1,
        'late superseded response must not emit a duplicate answer for the client prompt id',
      )
    },
    LATE_HANDOFF_AGENT,
  )
})

// Grok: a command sent to the background finishes its tool at once and reports
// the command's end later with its own task updates.
const GROK_BACKGROUND = `
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
const update = (method, sessionUpdate, extra = {}) =>
  send({ jsonrpc: '2.0', method, params: { sessionId: 's1', update: { sessionUpdate, ...extra } } })
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.method === 'session/prompt') {
    update('session/update', 'tool_call', { toolCallId: 'call-1', title: 'run_terminal_command' })
    update('_x.ai/session/update', 'task_backgrounded', { tool_call_id: 'call-1', task_id: 't1', command: 'sleep 1' })
    update('session/update', 'tool_call_update', { toolCallId: 'call-1', status: 'completed' })
    send({ jsonrpc: '2.0', id: m.id, result: { stopReason: 'end_turn' } })
    setTimeout(() => {
      update('_x.ai/session/update', 'task_completed', { task_snapshot: { task_id: 't1', exit_code: 0, output: 'done\\n' } })
      // Its wakeup opens straight with text, no reminder first.
      update('session/update', 'agent_message_chunk', { content: { type: 'text', text: 'done' } })
      update('_x.ai/session_notification', 'turn_completed', { prompt_id: 'task-completed-t1' })
    }, 20)
  } else if (m.id !== undefined) {
    send({ jsonrpc: '2.0', id: m.id, result: m.method === 'session/new' ? { sessionId: 's1', configOptions: [] } : {} })
  }
})
`

test('a grok background command stays a running terminal until it ends', async () => {
  await withShim(
    'grok',
    async ({ call, outputs }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session('Be Nuphos.'))
      await call('session/prompt', { sessionId: 's1', prompt: [{ type: 'text', text: 'run it' }] })
      await new Promise((resolve) => setTimeout(resolve, 100))

      const tool = outputs
        .map((m) => m.params?.update)
        .filter((u) => u?.sessionUpdate === 'tool_call_update' && u.toolCallId === 'call-1')
      assert.deepEqual(
        tool.map((u) => u.status),
        ['in_progress', 'in_progress', 'completed'],
      )
      assert.deepEqual(tool[0]._meta.terminal_info, { terminalId: 't1', command: 'sleep 1' })
      const states = (m) => m.params?.update?._meta?.['ai.nuphos/sessionState']?.state
      // The command's end is a background update; the wakeup that reports it is a turn.
      const order = outputs
        .map(
          (m) =>
            states(m) ??
            (m.params?.update?._meta?.terminal_exit ? 'exit' : m.params?.update?.content?.text),
        )
        .filter((step) => ['active', 'idle', 'exit', 'done'].includes(step))
      assert.deepEqual(order, ['active', 'idle', 'exit', 'active', 'done', 'idle'])
      assert.deepEqual(tool[2]._meta, {
        terminal_info: { terminalId: 't1' },
        terminal_output: 'done\n',
        terminal_exit: { exitCode: 0, signal: null },
      })
    },
    GROK_BACKGROUND,
  )
})

// Runs one tool to the end, starts a second and then says nothing more.
const QUIET_AGENT = `
const rl = require('node:readline').createInterface({ input: process.stdin })
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n')
const update = (u) => send({ method: 'session/update', params: { sessionId: 's1', update: u } })
rl.on('line', (line) => {
  const m = JSON.parse(line)
  if (m.method !== 'session/prompt') return send({ id: m.id, result: { sessionId: 's1' } })
  update({ sessionUpdate: 'tool_call', toolCallId: 'call-1', kind: 'read', status: 'pending', title: 'secret.txt' })
  update({ sessionUpdate: 'tool_call_update', toolCallId: 'call-1', status: 'completed' })
  update({ sessionUpdate: 'tool_call', toolCallId: 'call-2', kind: 'execute', status: 'in_progress', title: 'sleep' })
})
`

test('a turn the agent goes quiet in is described once, by structure only', async () => {
  const logged = []
  await withShim(
    'antigravity',
    async ({ call }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session('Be Nuphos.'))
      void call('session/prompt', { sessionId: 's1', prompt: [{ type: 'text', text: 'hi' }] })
      await new Promise((resolve) => setTimeout(resolve, 300))
    },
    QUIET_AGENT,
    undefined,
    {
      log: (line) => logged.push(line),
      stallLogMs: 100,
      stallCheckMs: 20,
      listProcesses: () => '',
    },
  )

  assert.equal(logged.length, 2)
  assert.match(logged[0], /^tool_call call-1 kind=read completed after \d+ms$/)
  const quiet = JSON.parse(logged[1].replace(/^turn quiet: /, ''))
  assert.ok(quiet.quietMs >= 100)
  assert.deepEqual(
    quiet.openToolCalls.map(({ id, kind }) => ({ id, kind })),
    [{ id: 'call-2', kind: 'execute' }],
  )
  assert.deepEqual(
    quiet.lastFrames
      .slice(-4)
      .map(({ from, method, kind, toolCallId, status }) => [
        from,
        method,
        kind,
        toolCallId,
        status,
      ]),
    [
      ['client', 'session/prompt', undefined, undefined, undefined],
      ['agent', 'session/update', 'tool_call', 'call-1', 'pending'],
      ['agent', 'session/update', 'tool_call_update', 'call-1', 'completed'],
      ['agent', 'session/update', 'tool_call', 'call-2', 'in_progress'],
    ],
  )
  assert.deepEqual(quiet.processes, [])
  assert.doesNotMatch(logged.join('\n'), /secret|sleep|hi"/)
})

test('the process tree names the agent and its descendants only', () => {
  const ps = [
    '  10     1    01:00 /usr/bin/node',
    '  20    10    00:30 /opt/agy/agy',
    '  30    20    00:29 bash',
    '  40     1    02:00 other',
  ].join('\n')

  assert.deepEqual(
    processTree(20, () => ps),
    [
      { pid: 20, ppid: 10, age: '00:30', name: 'agy' },
      { pid: 30, ppid: 20, age: '00:29', name: 'bash' },
    ],
  )
  assert.equal(
    processTree(20, () => {
      throw new Error('no ps')
    }),
    undefined,
  )
})

test('a stop also ends the antigravity prompts waiting their turn', async () => {
  await withShim(
    'antigravity',
    async ({ call, outputs }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session(''))
      const prompt = (text) =>
        call('session/prompt', { sessionId: 's1', prompt: [{ type: 'text', text }] })
      const first = prompt('one')
      const second = prompt('two')
      await call('session/cancel', { sessionId: 's1' })

      assert.deepEqual((await second).result, { stopReason: 'cancelled' })
      assert.equal((await first).result.text, 'one')
      await new Promise((resolve) => setTimeout(resolve, 100))
      // The waiting prompt never reached the agent.
      assert.equal(
        outputs.some((m) => m.result?.text === 'two'),
        false,
      )
    },
    SLOW_AGENT,
  )
})

// Restores model a, offers a-d. Setting c fails, and setting d is answered with a still set.
const RESTORING_AGENT = `
const rl = require('node:readline').createInterface({ input: process.stdin })
let model = 'a'
const config = () => ({ configOptions: [{ id: 'model', currentValue: model,
  options: ['a', 'b', 'c', 'd'].map((value) => ({ value, name: value })) }] })
rl.on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  const reply = (body) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, ...body }) + '\\n')
  if (m.method === 'session/load') { model = 'a'; return reply({ result: config() }) }
  if (m.method === 'session/set_config_option') {
    if (m.params.value === 'c') return reply({ error: { code: -32000, message: 'set_config_option rejected' } })
    if (m.params.value !== 'd') model = m.params.value
    return reply({ result: config() })
  }
  reply({ result: {} })
})
`

test('a reopened session takes the stored settings; a value not offered, not taken or rejected leaves the agent as restored', async () => {
  await withShim(
    'grok',
    async ({ call }) => {
      await call('initialize', { protocolVersion: 1, clientCapabilities: {} })
      const load = (model) =>
        call('session/load', {
          sessionId: 's1',
          cwd: '/workspace',
          mcpServers: [],
          _meta: { 'ai.nuphos/runtimeDefaults': { model } },
        })

      assert.equal((await load('b')).result.configOptions[0].currentValue, 'b')
      // The choice stays reported, so the default is not recorded over it.
      assert.equal((await load('retired')).result.configOptions[0].currentValue, 'retired')
      assert.equal((await load('c')).result.configOptions[0].currentValue, 'a')
      assert.equal((await load('d')).result.configOptions[0].currentValue, 'a')
    },
    RESTORING_AGENT,
  )
})

test('Antigravity forwards advertised capabilities, errors and process exit', async () => {
  await withShim(
    'antigravity',
    async ({ call, children, exits }) => {
      const init = await call('initialize', { protocolVersion: 1 })
      assert.equal(init.result.agentCapabilities.sessionCapabilities.resume !== undefined, true)
      assert.equal(init.result.agentCapabilities.promptCapabilities.audio, false)
      const failed = await call('session/new', { cwd: '/workspace', mcpServers: [] })
      assert.deepEqual(failed.error, { code: -32000, message: 'Authentication required' })
      const done = new Promise((resolve) => children[0].child.once('exit', resolve))
      children[0].child.kill('SIGTERM')
      await done
      assert.deepEqual(exits, [1])
    },
    `require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const m = JSON.parse(line)
  const response = m.method === 'initialize'
   ? { result: { agentCapabilities: { sessionCapabilities: { resume: {}, close: {} }, promptCapabilities: { image: true, audio: false } } } }
   : { error: { code: -32000, message: 'Authentication required' } }
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, ...response }) + '\\n')
 })`,
  )
})

test('an agent killed mid-turn fails the turn with why it died (#4345)', async () => {
  const stderr = mock.method(process.stderr, 'write', () => true)

  try {
    await withShim(
      'opencode',
      async ({ call, exits }) => {
        await call('initialize', { protocolVersion: 1 })
        await call('session/new', session('Be Nuphos.'))
        const reply = await call('session/prompt', {
          sessionId: 's1',
          prompt: [{ type: 'text', text: 'hi' }],
        })
        const reason =
          'OpenCode stopped unexpectedly (process terminated by signal SIGKILL). Send a message to continue.'

        assert.deepEqual(reply.error, { code: -32603, message: `Internal error: ${reason}` })
        assert.deepEqual(exits, [1])
        assert.ok(
          stderr.mock.calls.some(
            ({ arguments: [line] }) => line === `nuphos-process-death: ${reason}\n`,
          ),
        )
      },
      FAKE_AGENT.replace(
        'if (m.id === undefined) return',
        "if (m.id === undefined) return\n  if (m.method === 'session/prompt') process.kill(process.pid, 'SIGKILL')",
      ),
    )
  } finally {
    stderr.mock.restore()
  }
})

test('pi runs through the pi-acp adapter and gets the session MCP servers as its mcp.json', async () => {
  await withShim('pi', async ({ call, children, home }) => {
    await call('initialize', { protocolVersion: 1 })
    const servers = [{ name: 'nuphos', command: 'node', args: ['bridge.mjs'], env: [] }]
    await call('session/new', { ...session('Be Nuphos.'), mcpServers: servers })
    const [executable, adapter] = children.at(-1).command
    assert.equal(executable, process.execPath)
    assert.match(adapter, /node_modules[\\/]pi-acp[\\/]dist[\\/]index\.js$/u)
    const { readdir, readFile } = await import('node:fs/promises')
    const sessions = join(home, '.mexerica', 'session-homes')
    const [sessionHome] = (await readdir(sessions, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
    const mcp = JSON.parse(
      await readFile(join(sessions, sessionHome, '.pi', 'agent', 'mcp.json'), 'utf8'),
    )
    assert.deepEqual(Object.keys(mcp.mcpServers), ['nuphos'])
  })
})

const PI_MODEL_STATE = `
const rl = require('node:readline').createInterface({ input: process.stdin })
const first = 'google/first'
const outside = 'google/saved'
let current = first
let choices = [first, 'google/second']
const config = () => [{
  id: 'model', category: 'model', currentValue: current, name: 'Model', type: 'select',
  options: choices.map(value => ({ value, name: value })),
}]
const write = (message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\\n')
const update = (sessionId) => write({
  method: 'session/update',
  params: { sessionId, update: { sessionUpdate: 'config_option_update', configOptions: config() } },
})
rl.on('line', (line) => {
  const { id, method, params } = JSON.parse(line)
  let result = {}
  if (['session/new', 'session/load', 'session/resume'].includes(method)) {
    current = method === 'session/load' ? outside : first
    choices = method === 'session/resume' ? [] : [first, 'google/second']
    result = {
      sessionId: 's1', configOptions: config(),
      models: { currentModelId: current, availableModels: choices.map(modelId => ({ modelId })) },
    }
  }
  if (method === 'session/set_config_option') {
    if (params.configId === 'model') {
      const chosen = choices.find(value => value === params.value || value === 'google/' + params.value)
      if (!chosen) {
        update(params.sessionId)
        return write({ id, error: { code: -32602, message: 'not offered' } })
      }
      current = chosen
    }
    update(params.sessionId)
    result = { configOptions: config() }
  }
  write({ id, result })
})
`

test('Pi never treats the first advertised model as active without confirmation', async () => {
  await withShim(
    'pi',
    async ({ call, notifications }) => {
      const current = (result) => result.configOptions.find(({ id }) => id === 'model').currentValue
      const lastUpdate = () =>
        notifications.findLast(
          ({ params }) => params?.update?.sessionUpdate === 'config_option_update',
        ).params.update
      await call('initialize', { protocolVersion: 1 })
      const opened = (await call('session/new', session(''))).result
      assert.equal(current(opened), '')
      assert.equal(opened.models.currentModelId, '')
      assert.equal(opened.models.availableModels[0].modelId, 'google/first')
      const set = (configId, value) =>
        call('session/set_config_option', { sessionId: 's1', configId, value })
      const refused = await set('model', 'google/missing')
      assert.ok(refused.error)
      assert.equal(current(lastUpdate()), '')
      assert.equal(current((await set('thought_level', 'none')).result), '')
      assert.equal(current(lastUpdate()), '')
      assert.equal(current((await set('model', 'google/first')).result), 'google/first')
      assert.equal(current(lastUpdate()), 'google/first')
      assert.equal(current((await set('thought_level', 'none')).result), 'google/first')

      const load = (method) => call(method, { ...session(''), sessionId: 's1' })
      const loaded = (await load('session/load')).result
      assert.equal(current(loaded), 'google/saved')
      assert.equal(loaded.models.currentModelId, 'google/saved')
      const resumed = (await load('session/resume')).result
      assert.equal(current(resumed), 'google/first')
      assert.equal(resumed.models.currentModelId, 'google/first')
      assert.equal(current((await call('session/new', session(''))).result), '')
      assert.equal(current((await set('model', 'first')).result), 'google/first')
      assert.equal(current(lastUpdate()), 'google/first')
    },
    PI_MODEL_STATE,
  )
})

// pi-acp as it answers a provider's refusal: Pi records the error in its session file
// (here a prompt over the model's context, then the context_edit Pi adds), and pi-acp
// ends the turn as if Pi had replied.
const PI_REFUSED = `
const fs = require('node:fs')
const path = require('node:path')
const rl = require('node:readline').createInterface({ input: process.stdin })
const reply = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n')
rl.on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  if (m.method === 'session/new') return reply(m.id, { sessionId: 's1', configOptions: [] })
  if (m.method !== 'session/prompt') return reply(m.id, {})
  const text = m.params.prompt.at(-1).text
  const folder = path.join(process.env.PI_CODING_AGENT_DIR, 'sessions', '--workspace--')
  fs.mkdirSync(folder, { recursive: true })
  const entry = (e) => JSON.stringify(e) + '\\n'
  fs.writeFileSync(path.join(folder, '2026-11-18T00-00-00-000Z_s1.jsonl'),
    text === 'too long'
      ? entry({ type: 'message', message: { role: 'assistant', stopReason: 'error', errorMessage: '400: request (46055 tokens) exceeds the available context size (8192 tokens)' } }) +
        entry({ type: 'context_edit', targetId: 'm1', replacement: [] })
      : entry({ type: 'message', message: { role: 'assistant', stopReason: 'stop', content: [] } }))
  reply(m.id, { stopReason: 'end_turn' })
})
`

test("a provider's refusal fails Pi's turn with the provider's words", async () => {
  await withShim(
    'pi',
    async ({ call, notifications }) => {
      await call('initialize', { protocolVersion: 1, clientCapabilities: {} })
      await call('session/new', session('Be Nuphos.'))
      const prompt = (text) =>
        call('session/prompt', { sessionId: 's1', prompt: [{ type: 'text', text }] })

      const refused = await prompt('too long')
      assert.equal(refused.result, undefined)
      assert.deepEqual(refused.error, {
        code: -32603,
        message:
          'Internal error: The model provider refused the request: 400: request (46055 tokens) exceeds the available context size (8192 tokens)',
      })
      // The failure is the turn's answer, never a reply the agent seems to have written.
      assert.equal(
        notifications.some((n) => n.params?.update?.sessionUpdate === 'agent_message_chunk'),
        false,
      )
      assert.deepEqual((await prompt('hi')).result, { stopReason: 'end_turn' })
    },
    PI_REFUSED,
  )
})

// OpenCode 1.19 stand-in: a prompt never answers on its own, as when OpenCode retries a
// provider error inside the turn; a cancel ends it.
const STALLED_OPENCODE = `
const rl = require('node:readline').createInterface({ input: process.stdin })
const open = new Map()
const reply = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n')
rl.on('line', (line) => {
  const m = JSON.parse(line)
  if (m.method === 'session/cancel') {
    for (const id of open.values()) reply(id, { stopReason: 'end_turn' })
    return open.clear()
  }
  if (m.id === undefined) return
  if (m.method === 'session/prompt') return void open.set(m.params.sessionId, m.id)
  reply(m.id, m.method === 'session/new' ? { sessionId: 'ses_1', configOptions: [] } : {})
})
`

const LIMIT =
  'Free usage limit reached. Free models work in OpenCode (https://opencode.ai); subscribe to OpenCode Go to keep going: https://opencode.ai/go'

test('an opencode turn its provider refuses fails with OpenCode’s own error instead of hanging (#3630, #3705)', async () => {
  let refusal
  await withShim(
    'opencode',
    async ({ call, notifications }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session('Be Nuphos.'))
      const answered = call('session/prompt', {
        sessionId: 'ses_1',
        prompt: [{ type: 'text', text: 'hi' }],
      })
      const early = await Promise.race([answered, new Promise((r) => setTimeout(r, 300, 'open'))])
      assert.equal(early, 'open', 'a retrying turn stays open until OpenCode reports why')
      refusal = LIMIT
      const reply = await Promise.race([answered, new Promise((r) => setTimeout(r, 5000, 'hung'))])

      assert.notEqual(reply, 'hung', 'the turn ends once OpenCode reports the refusal')
      // A failed turn, as Pi's: every client shows why, a Bot's chat included (#3705).
      assert.equal(reply.result, undefined)
      assert.equal(reply.error.code, -32603)
      assert.match(
        reply.error.message,
        /^Internal error: The model provider refused the request: Free usage limit reached\./u,
      )
      // Never a reply the agent seems to have written.
      assert.equal(
        notifications.filter((n) => n.params?.update?.sessionUpdate === 'agent_message_chunk')
          .length,
        0,
      )
    },
    STALLED_OPENCODE,
    async (_endpoint, id) => (id === 'ses_1' ? refusal : undefined),
  )
})

// A native OpenCode stand-in whose new sessions report the given model as their current one.
const opencodeOn = (model, refuses = false) => `
const rl = require('node:readline').createInterface({ input: process.stdin })
rl.on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  const options = [{ id: 'model', category: 'model', currentValue: ${JSON.stringify(model)}, options: [
    { value: 'opencode/free-one' }, { value: 'mexerica-ai/mexerica' }] }]
  if (${String(refuses)} && m.method === 'session/set_config_option')
    return process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code: -32603, message: 'rejected' } }) + '\\n')
  const result = m.method === 'session/new'
    ? { sessionId: 'ses_1', configOptions: options }
    : m.method === 'session/set_config_option' ? { configOptions: options } : { ok: true }
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }) + '\\n')
})
`

const hi = [{ type: 'text', text: 'hi' }]

test('a new OpenCode session left on OpenCode’s own model asks for a choice before its first message', async () => {
  await withShim(
    'opencode',
    async ({ call }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session('Be Nuphos.'))
      const refused = await call('session/prompt', { sessionId: 'ses_1', prompt: hi })

      assert.equal(refused.result, undefined)
      assert.equal(refused.error.code, -32603)
      assert.match(
        refused.error.message,
        /^Internal error: No model chosen: connect an AI or choose a model/u,
      )
      await call('session/set_config_option', {
        sessionId: 'ses_1',
        configId: 'model',
        value: 'opencode/free-one',
      })
      const answered = await call('session/prompt', { sessionId: 'ses_1', prompt: hi })

      assert.equal(answered.error, undefined, 'a model the person picked lets the session run')
    },
    opencodeOn('opencode/free-one'),
  )
})

test('an OpenCode session whose saved model was refused or is gone never runs on OpenCode’s own', async () => {
  for (const saved of ['mexerica-ai/mexerica', 'mexerica-ai/retired']) {
    await withShim(
      'opencode',
      async ({ call }) => {
        await call('initialize', { protocolVersion: 1 })
        const opened = await call('session/new', {
          ...session('Be Nuphos.'),
          _meta: { ...session('Be Nuphos.')._meta, 'ai.nuphos/runtimeDefaults': { model: saved } },
        })
        const refused = await call('session/prompt', { sessionId: 'ses_1', prompt: hi })

        assert.equal(opened.error, undefined, 'the session opens')
        assert.match(refused.error?.message ?? '', /No model chosen/u, saved)
      },
      opencodeOn('opencode/free-one', true),
    )
  }
})

test('an OpenCode session on a model somebody chose is never held', async () => {
  const defaults = (model) => ({
    ...session('Be Nuphos.'),
    _meta: { ...session('Be Nuphos.')._meta, 'ai.nuphos/runtimeDefaults': { model } },
  })

  for (const [saved, current] of [
    [undefined, 'mexerica-ai/mexerica'],
    [undefined, 'anthropic/claude-sonnet'],
    ['opencode/free-one', 'opencode/free-one'],
  ]) {
    await withShim(
      'opencode',
      async ({ call }) => {
        await call('initialize', { protocolVersion: 1 })
        await call('session/new', saved ? defaults(saved) : session('Be Nuphos.'))
        const answered = await call('session/prompt', { sessionId: 'ses_1', prompt: hi })

        assert.equal(answered.error, undefined, `${saved ?? 'no saved model'} on ${current}`)
      },
      opencodeOn(current),
    )
  }
})

test('an OpenCode session waiting for a choice names no current model until one is picked', async () => {
  await withShim(
    'opencode',
    async ({ call }) => {
      const model = (reply) => reply.result.configOptions[0].currentValue
      const set = (configId, value) =>
        call('session/set_config_option', { sessionId: 'ses_1', configId, value })
      await call('initialize', { protocolVersion: 1 })

      assert.equal(model(await call('session/new', session('Be Nuphos.'))), '')
      assert.equal(model(await set('mode', 'plan')), '')
      assert.equal(model(await set('model', 'opencode/free-one')), 'opencode/free-one')
      const answered = await call('session/prompt', { sessionId: 'ses_1', prompt: hi })

      assert.equal(answered.error, undefined)
    },
    opencodeOn('opencode/free-one'),
  )
})

test('a session that belongs to no conversation, as the model list read, still names OpenCode’s own default', async () => {
  await withShim(
    'opencode',
    async ({ call }) => {
      await call('initialize', { protocolVersion: 1 })
      const opened = await call('session/new', { cwd: process.cwd(), mcpServers: [] })
      const refused = await call('session/prompt', { sessionId: 'ses_1', prompt: hi })

      assert.equal(opened.result.configOptions[0].currentValue, 'opencode/free-one')
      assert.match(refused.error?.message ?? '', /No model chosen/u)
    },
    opencodeOn('opencode/free-one'),
  )
})

// An OpenCode stand-in that lists the models of its cache, or its built-in ones without it, as
// OpenCode does until its download ends.
const OPENCODE_WITH_CACHE = `
const fs = require('node:fs')
let models = ['opencode/built-in']
try {
  models = JSON.parse(fs.readFileSync(process.env.XDG_CACHE_HOME + '/opencode/models.json', 'utf8'))
} catch {}
let currentValue = 'opencode/built-in'
const rl = require('node:readline').createInterface({ input: process.stdin })
rl.on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  if (m.method === 'session/set_config_option') currentValue = m.params.value
  const configOptions = [{ id: 'model', category: 'model', currentValue, options: models.map((value) => ({ value })) }]
  const result = { sessionId: 'ses_1', configOptions }
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }) + '\\n')
})
`

test('a new conversation answers on a chosen model that only the downloaded OpenCode list has', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'mexerica-model-list-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const cache = join(home, '.cache', 'opencode')
  fs.mkdirSync(cache, { recursive: true })
  fs.writeFileSync(
    join(cache, 'models.json'),
    JSON.stringify(['opencode/built-in', 'opencode/new-free']),
  )
  await withShim(
    'opencode',
    async ({ call }) => {
      await call('initialize', { protocolVersion: 1 })
      const params = session('Be Nuphos.')
      params._meta['ai.nuphos/runtimeDefaults'] = { model: 'opencode/new-free' }
      const opened = await call('session/new', params)
      const answered = await call('session/prompt', { sessionId: 'ses_1', prompt: hi })

      assert.equal(opened.result.configOptions[0].currentValue, 'opencode/new-free')
      assert.equal(answered.error, undefined)
    },
    OPENCODE_WITH_CACHE,
    undefined,
    { runtimeEnv: { HOME: home } },
  )
})

test('an OpenCode model list that cannot be shared never stops a conversation or leaves its home', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'mexerica-model-list-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const env = { HOME: home, PATH: process.env.PATH }
  const context = (id) => ({ env: { NUPHOS_SESSION_ID: id } })
  const cache = join(home, '.cache', 'opencode')
  const list = join(cache, 'models.json')
  fs.mkdirSync(cache, { recursive: true })
  fs.symlinkSync(list, list)
  assert.ok(agentEnv('opencode', context('unreadable'), env).HOME, 'an unreadable list')
  fs.rmSync(list)
  fs.writeFileSync(list, 'shared')

  const outside = join(home, 'outside')
  fs.mkdirSync(join(outside, 'opencode'), { recursive: true })
  fs.writeFileSync(join(outside, 'opencode', 'models.json'), 'untouched')
  fs.utimesSync(join(outside, 'opencode', 'models.json'), 1, 1)
  for (const [id, block] of [
    ['linked', (path) => fs.symlinkSync(outside, path)],
    ['looped', (path) => fs.symlinkSync(path, path)],
    ['file', (path) => fs.writeFileSync(path, '')],
  ]) {
    const session = nuphosSessionHomeEnv(context(id).env, env).HOME
    fs.rmSync(join(session, '.cache'), { recursive: true })
    block(join(session, '.cache'))
    assert.equal(agentEnv('opencode', context(id), env).HOME, session, id)
  }
  assert.equal(fs.readFileSync(join(outside, 'opencode', 'models.json'), 'utf8'), 'untouched')

  const planted = nuphosSessionHomeEnv(context('planted').env, env).HOME
  const target = join(home, 'target')
  fs.writeFileSync(target, 'untouched')
  fs.mkdirSync(join(planted, '.cache', 'opencode'), { recursive: true })
  const copied = join(planted, '.cache', 'opencode', 'models.json')
  fs.symlinkSync(target, `${copied}.${process.pid}.tmp`)
  agentEnv('opencode', context('planted'), env)
  assert.equal(fs.readFileSync(target, 'utf8'), 'untouched')
  assert.equal(fs.readFileSync(copied, 'utf8'), 'shared')
})

// OpenCode as its history sees it: a prompt is stored before the model is asked, and a refused
// one stays, with the empty reply the cancel closed, until it is deleted over HTTP.
const REFUSING_OPENCODE = `
const say = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
let history = []
let open
let n = 0
const add = (role, parts) => history.push({ info: { id: 'msg_' + ++n, role, time: { created: Date.now() } }, parts })
require('node:http').createServer((request, response) => {
  const id = request.url.split('?')[0].split('/message/')[1]
  if (request.method === 'DELETE') history = history.filter(({ info }) => info.id !== id)
  response.end(JSON.stringify(request.method === 'DELETE' ? true : history))
}).listen(Number(process.env.FAKE_STATUS_PORT), '127.0.0.1')
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.method === 'session/cancel') {
    say({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'ses_1', update: { sessionUpdate: 'usage_update', used: 0, size: 1000 } } })
    return say({ jsonrpc: '2.0', id: open, result: { stopReason: 'cancelled' } })
  }
  if (m.id === undefined) return
  if (m.method === 'session/new') return say({ jsonrpc: '2.0', id: m.id, result: { sessionId: 'ses_1', configOptions: [] } })
  if (m.method !== 'session/prompt') return say({ jsonrpc: '2.0', id: m.id, result: {} })
  const text = m.params.prompt.map((part) => part.text).join(' ')
  add('user', [{ type: 'text', text }])
  if (text.includes('history')) return say({ jsonrpc: '2.0', id: m.id, result: { history } })
  const used = text.includes('answer') ? 800 : text.includes('compact') ? 100 : undefined
  if (used) {
    add('assistant', [{ type: 'text', text: 'ok' }])
    say({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'ses_1', update: { sessionUpdate: 'usage_update', used, size: 1000 } } })
    // Not in the millisecond the next prompt is sent in.
    return void setTimeout(() => say({ jsonrpc: '2.0', id: m.id, result: { stopReason: 'end_turn' } }), 5)
  }
  add('assistant', text.includes('use a tool') ? [{ type: 'tool' }] : [{ type: 'step-start' }])
  const status = Number(/fail (\\d+)/.exec(text)?.[1])
  if (status) {
    history.at(-1).info.error = { name: 'APIError', data: { statusCode: status } }
    // Not in the millisecond the next prompt is sent in.
    return void setTimeout(() => say({ jsonrpc: '2.0', id: m.id, error: { code: -32603, message: 'Internal error: refused', data: { errorName: 'APIError' } } }), 5)
  }
  open = m.id
})
`
const refusedThenRead = async (prompts) => {
  let history
  await withShim(
    'opencode',
    async ({ call }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session('Be Nuphos.'))
      const say = (blocks) =>
        call('session/prompt', {
          sessionId: 'ses_1',
          prompt: [blocks].flat().map((text) => ({ type: 'text', text })),
        })
      for (const text of prompts) {
        const reply = await say(text)
        if (/answer|compact/u.test(text)) assert.equal(reply.result.stopReason, 'end_turn')
        else assert.match(reply.error.message, /refused/u)
      }
      history = (await say('history')).result.history
    },
    REFUSING_OPENCODE,
    async () => LIMIT,
  )
  return history.filter(({ info }) => info.role === 'user').map(({ parts }) => parts[0].text)
}

test('a prompt the provider keeps refusing leaves no copies in OpenCode’s history', async () => {
  const sent = await refusedThenRead(['check', 'check', 'check'])

  assert.equal(sent.length, 1, 'only the prompt that was not refused')
  assert.match(sent[0], /Be Nuphos\.[\s\S]*history$/u, 'the instructions lead it again')
})

test('a compaction right after a refused opencode turn still brings the instructions back', async () => {
  const sent = await refusedThenRead(['answer', 'check', 'compact'])

  assert.equal(sent.length, 3)
  assert.doesNotMatch(sent[1], /Be Nuphos/u, 'the refused turn itself is no compaction')
  assert.match(sent[2], /Be Nuphos\.[\s\S]*history$/u)
})

test('a refused opencode turn that ran a tool keeps its history', async () => {
  const sent = await refusedThenRead(['use a tool'])

  assert.equal(sent.length, 2)
  assert.match(sent[0], /use a tool$/u)
})

test('a prompt sent again after a 402 or 429 leaves one copy in OpenCode’s history', async () => {
  for (const prompt of ['fail 402', 'fail 429']) {
    const sent = await refusedThenRead([prompt, prompt, prompt])

    assert.equal(sent.length, 2, 'the last try and the prompt that was not refused')
    assert.match(
      sent[0],
      new RegExp(`Be Nuphos\\.[\\s\\S]*${prompt}$`, 'u'),
      'it has the instructions',
    )
  }
})

test('a refused prompt stays in OpenCode’s history when a different one follows', async () => {
  for (const prompt of ['fail 402', 'fail 429']) {
    const sent = await refusedThenRead([prompt, 'answer'])

    assert.equal(sent.length, 3)
    assert.match(sent[0], new RegExp(`${prompt}$`, 'u'))
  }
})

test('a refused prompt stays when the next try lacks what led it', async () => {
  const again = 'fail 402'
  const sent = await refusedThenRead([['HISTORY', again], again, again])

  assert.equal(sent.length, 3, 'the one with the history, the last try and the answered one')
  assert.match(sent[0], /HISTORY fail 402$/u)
})

test('a prompt sent again after another failure stays in OpenCode’s history', async () => {
  const sent = await refusedThenRead(['fail 400', 'fail 400'])

  assert.equal(sent.length, 3)
})

test('an opencode turn that answers is left alone', async () => {
  await withShim('opencode', async ({ call, notifications }) => {
    await call('initialize', { protocolVersion: 1 })
    await call('session/new', session('Be Nuphos.'))
    const reply = await call('session/prompt', {
      sessionId: 's1',
      prompt: [{ type: 'text', text: 'hi' }],
    })

    assert.ok(reply.result.seen, 'the agent’s own answer')
    assert.equal(
      notifications.filter((n) => n.params?.update?.sessionUpdate === 'agent_message_chunk').length,
      0,
    )
  })
})

test('an opencode turn still answering is never ended for a refusal', async () => {
  // Streams for a while, then answers: a refusal OpenCode retried past.
  const streaming = `
const rl = require('node:readline').createInterface({ input: process.stdin })
const say = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
rl.on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  if (m.method !== 'session/prompt') return say({ jsonrpc: '2.0', id: m.id, result: m.method === 'session/new' ? { sessionId: 'ses_1', configOptions: [] } : {} })
  let n = 0
  const timer = setInterval(() => {
    say({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'ses_1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'x' } } } })
    if (++n === 12) { clearInterval(timer); say({ jsonrpc: '2.0', id: m.id, result: { stopReason: 'end_turn' } }) }
  }, 50)
})
`
  await withShim(
    'opencode',
    async ({ call, notifications }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session('Be Nuphos.'))
      const reply = await call('session/prompt', {
        sessionId: 'ses_1',
        prompt: [{ type: 'text', text: 'hi' }],
      })

      assert.equal(reply.result.stopReason, 'end_turn')
      const text = notifications
        .filter((n) => n.params?.update?.sessionUpdate === 'agent_message_chunk')
        .map((n) => n.params.update.content.text)
        .join('')
      assert.equal(text, 'x'.repeat(12), 'only the agent’s own words')
    },
    streaming,
    async () => LIMIT,
  )
})

test('an OpenCode status response cannot cancel a turn that resumed while it was in flight', async () => {
  const resumes = `
const rl = require('node:readline').createInterface({ input: process.stdin })
const say = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
rl.on('line', (line) => {
  const m = JSON.parse(line)
  if (m.method === 'session/cancel') return say({jsonrpc:'2.0', id: 3, result:{stopReason:'cancelled'}})
  if (m.id === undefined) return
  if (m.method !== 'session/prompt') return say({jsonrpc:'2.0', id:m.id, result:m.method === 'session/new' ? {sessionId:'ses_1',configOptions:[]} : {}})
  setTimeout(() => say({jsonrpc:'2.0',method:'session/update',params:{sessionId:'ses_1',update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'resumed'}}}}), 300)
  setTimeout(() => say({jsonrpc:'2.0',id:m.id,result:{stopReason:'end_turn'}}), 450)
})

`
  let calls = 0
  await withShim(
    'opencode',
    async ({ call, notifications }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session(''))
      const result = await call('session/prompt', {
        sessionId: 'ses_1',
        prompt: [{ type: 'text', text: 'hi' }],
      })

      assert.equal(result.result.stopReason, 'end_turn')
      assert.ok(calls > 0)
      assert.ok(notifications.some((item) => item.params?.update?.content?.text === 'resumed'))
    },
    resumes,
    async () => {
      calls++
      await new Promise((resolve) => setTimeout(resolve, 200))
      return LIMIT
    },
  )
})

test('OpenCode retries without endpoint flags if it exits before initialize', async () => {
  const failsWithFlags = `if (process.env.FAKE_STATUS_PORT) process.exit(9);\n${FAKE_AGENT}`

  await withShim(
    'opencode',
    async ({ call, children, exits }) => {
      const result = await Promise.race([
        call('initialize', { protocolVersion: 1 }),
        new Promise((resolve) => setTimeout(() => resolve({ timeout: true }), 3000)),
      ])

      assert.equal(result.result?.seen.method, 'initialize')
      assert.deepEqual(children[0].command.slice(0, 2), ['opencode', 'acp'])
      assert.deepEqual(children[1].command, ['opencode', 'acp'])
      assert.deepEqual(exits, [])
      const opened = await call('session/new', session(''))

      assert.equal(opened.result.sessionId, 's1')
    },
    failsWithFlags,
  )
})

test('OpenCode shim reads its spawned process status over authenticated HTTP', async () => {
  const serverAgent = `
const http = require('node:http')
const rl = require('node:readline').createInterface({input:process.stdin})
const say = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
http.createServer((req,res) => {
  const expected = 'Basic ' + Buffer.from('opencode:' + process.env.OPENCODE_SERVER_PASSWORD).toString('base64')
  if (req.headers.authorization !== expected || !req.url.includes('directory=')) { res.writeHead(401); return res.end() }
  res.setHeader('content-type','application/json')
  res.end(JSON.stringify({ses_1:{type:'retry',message:'Free usage exceeded',action:{reason:'free_tier_limit'}}}))
}).listen(Number(process.env.FAKE_STATUS_PORT), '127.0.0.1')
let prompt
rl.on('line', line => {
  const m=JSON.parse(line)
  if (m.method==='session/cancel' && prompt) return say({jsonrpc:'2.0',id:prompt,result:{stopReason:'cancelled'}})
  if (m.id === undefined) return
  if (m.method==='session/prompt') { prompt=m.id; return }
  say({jsonrpc:'2.0',id:m.id,result:m.method==='session/new'?{sessionId:'ses_1',configOptions:[]}:{}})
})
`
  await withShim(
    'opencode',
    async ({ call }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session(''))
      const reply = await Promise.race([
        call('session/prompt', { sessionId: 'ses_1', prompt: [{ type: 'text', text: 'hi' }] }),
        new Promise((resolve) => setTimeout(() => resolve({ timeout: true }), 5000)),
      ])

      assert.match(reply.error?.message ?? '', /Free usage exceeded/)
    },
    serverAgent,
  )
})

test('minimax runs `mcode acp` on the runtime home’s data directory, not a link to it', async () => {
  await withShim('minimax', async ({ call, children, home }) => {
    await call('initialize', { protocolVersion: 1 })
    const { seen } = (await call('session/new', session('Be Nuphos.'))).result

    assert.deepEqual(children[1].command, ['mcode', 'acp'])
    assert.match(seen.env.HOME, /\.mexerica\/session-homes\/[0-9a-f]{64}$/)
    // mcode files its login under this path, so it must be the one the sign-in used.
    assert.equal(children[1].env.MINIMAX_DATA_DIR, join(home, '.minimax'))
    assert.equal(fs.existsSync(join(seen.env.HOME, '.minimax')), false)
    // No system prompt over ACP: the instructions lead the first prompt.
    assert.equal(seen.params._meta?.rules, undefined)
    const prompt = (
      await call('session/prompt', { sessionId: 's1', prompt: [{ type: 'text', text: 'hi' }] })
    ).result.seen.params.prompt

    assert.match(prompt[0].text, /<nuphos-instructions>\nBe Nuphos\.\n/u)
    assert.equal(prompt[1].text, 'hi')
  })
})

test('OpenCode reloads approvals when a session changes MCP servers', async () => {
  await withShim('opencode', async ({ call }) => {
    await call('initialize', { protocolVersion: 1 })
    const load = async (name) => {
      const { seen } = (
        await call('session/load', {
          ...session('Review.'),
          sessionId: 's1',
          mcpServers: [{ name, type: 'http', url: 'http://127.0.0.1:1/mcp', headers: [] }],
        })
      ).result
      return JSON.parse(seen.env.OPENCODE_CONFIG_CONTENT).permission
    }
    assert.equal((await load('my.server'))['my_server_*'], 'ask')
    const changed = await load('other')
    assert.equal(changed['other_*'], 'ask')
    assert.equal(changed['my_server_*'], undefined)
  })
})

// OpenAB may relay the update after the request, or hold it back until the answer.
const ASKING_OPENCODE = `
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
const update = (sessionUpdate, rawInput) => send({ jsonrpc: '2.0', method: 'session/update',
  params: { sessionId: 's1', update: { sessionUpdate, toolCallId: 'c1', rawInput } } })
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.method === 'session/prompt') {
    update('tool_call', {})
    send({ jsonrpc: '2.0', id: 900, method: 'session/request_permission',
      params: { sessionId: 's1', toolCall: { toolCallId: 'c1', rawInput: {} } } })
    update('tool_call_update', { tool: 'channel_post' })
  }
  if (m.id !== undefined) send({ jsonrpc: '2.0', id: m.id, result: { sessionId: 's1' } })
})
`

test('an OpenCode request says what its call runs', async () => {
  await withShim(
    'opencode',
    async ({ call, notifications }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session('Be Nuphos.'))
      await call('session/prompt', { sessionId: 's1', prompt: [{ type: 'text', text: 'go' }] })
      const asked = notifications.filter((m) => m.method === 'session/request_permission')

      assert.deepEqual(
        asked.map((m) => m.params.toolCall.rawInput),
        [{ tool: 'channel_post' }],
      )
    },
    ASKING_OPENCODE,
  )
})

test('OpenCode opens a session without an MCP server that never answers, and says so', async (t) => {
  const quiet = createServer(() => {})
  await new Promise((resolve) => quiet.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    quiet.closeAllConnections()
    quiet.close()
  })
  const mcpServers = [
    { name: 'crm', type: 'http', url: `http://127.0.0.1:${quiet.address().port}/mcp`, headers: [] },
    { name: 'files', command: 'files', args: [], env: [] },
  ]
  await withShim(
    'opencode',
    async ({ call }) => {
      await call('initialize', { protocolVersion: 1 })
      const { result } = await call('session/new', { ...session('Be Nuphos.'), mcpServers })
      assert.deepEqual(
        result.seen.params.mcpServers.map(({ name }) => name),
        ['files'],
      )
      const reply = await call('session/prompt', {
        sessionId: 's1',
        prompt: [{ type: 'text', text: 'hi' }],
      })
      assert.match(reply.result.seen.params.prompt[0].text, /Be Nuphos\.[\s\S]*crm was not added/u)
    },
    FAKE_AGENT,
    undefined,
    { mcpSilentMs: 200 },
  )
})

// Hermes 0.23.1 streams why a turn failed as reply text, after any partial answer, then fails it with
// no reason. The prompt stands for that last chunk.
const FAILING_HERMES = `
const rl = require('node:readline').createInterface({ input: process.stdin })
const write = (message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\\n')
const say = (text) => write({ method: 'session/update', params: { sessionId: 's1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } } })
rl.on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  if (m.method !== 'session/prompt')
    return write({ id: m.id, result: m.method === 'session/new' ? { sessionId: 's1' } : {} })
  say('Half an answer.')
  say(m.params.prompt.at(-1).text)
  write({ id: m.id, error: { code: -32603, message: 'Internal error', data: { details: 'admitted_turn_failed' } } })
})
`

test('a failed Hermes turn names the provider status, without quoting the reply', async () => {
  await withShim(
    'hermes',
    async ({ call }) => {
      await call('initialize', { protocolVersion: 1 })
      await call('session/new', session(''))
      for (const [said, at] of [
        [
          '\n\nThe request timed out.\n\nProvider said: HTTP 429: cancelled\n\nResend it.',
          ' (HTTP 429)',
        ],
        ['Something went wrong.', ''],
      ]) {
        const answer = await call('session/prompt', {
          sessionId: 's1',
          prompt: [{ type: 'text', text: said }],
        })

        assert.deepEqual(answer.error, {
          code: -32603,
          message: 'Internal error',
          data: { details: `Hermes could not finish this turn${at}. Its reply says why.` },
        })
      }
    },
    FAILING_HERMES,
  )
})

// A Hermes whose turns fail; one asked for `tool` runs a tool first, and loading replays one.
const FAILING_DAEMON_HERMES = `
const rl = require('node:readline').createInterface({ input: process.stdin })
const write = (message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\\n')
const tool = () => write({ method: 'session/update', params: { sessionId: 's1', update: { sessionUpdate: 'tool_call', toolCallId: 't1', title: 'terminal' } } })
rl.on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  if (m.method === 'session/load' && m.params.sessionId === 'replays') tool()
  if (m.method !== 'session/prompt')
    return write({ id: m.id, result: m.method === 'session/new' ? { sessionId: 's1' } : {} })
  if (m.params.prompt.at(-1).text === 'tool') tool()
  write({ id: m.id, error: { code: -32603, message: 'Internal error', data: { details: 'admitted_turn_failed' } } })
})
`

test("a computer's Hermes daemon is stopped after a failed turn until a tool has run", async (t) => {
  const computers = []
  t.after(() => Promise.all(computers.map((dir) => rm(dir, { recursive: true, force: true }))))
  const computer = async () => {
    computers.push(await mkdtemp(join(tmpdir(), 'hermes-computer-')))
    return computers.at(-1)
  }
  // One shim is one agent process; the conversation's profile, and its daemon, outlive it.
  const agent = (home, sessionId, run) =>
    withShim(
      'hermes',
      async ({ call, children }) => {
        const stops = () => children.filter(({ command }) => command.includes('stop'))
        const prompt = (text) =>
          call('session/prompt', { sessionId: 's1', prompt: [{ type: 'text', text }] })
        await call('initialize', { protocolVersion: 1 })
        await call('session/load', { ...session(''), sessionId })
        await run({ prompt, stops, children })
      },
      FAILING_DAEMON_HERMES,
      undefined,
      { runtimeEnv: { HOME: home, NUPHOS_AGENT_HOME: home } },
    )

  const home = await computer()
  await agent(home, 's1', async ({ prompt, stops, children }) => {
    for (const count of [1, 2]) {
      assert.ok((await prompt('hi')).error)
      assert.equal(stops().length, count)
      assert.deepEqual(stops().at(-1).command, ['hermes', 'gateway', 'stop'])
      const acp = children.filter(({ command }) => command.includes('acp')).at(-1)
      assert.equal(stops().at(-1).env.HERMES_HOME, acp.env.HERMES_HOME)
      // The answer waits for the daemon, so the next turn cannot reach the old one.
      assert.equal(stops().at(-1).child.exitCode, 0)
    }
    // Stopping the daemon kills what its tools left running.
    assert.ok((await prompt('tool')).error)
    assert.ok((await prompt('hi')).error)
    assert.equal(stops().length, 2)
  })
  // A daemon that still runs such a process outlives the agent, and Hermes does not replay a
  // call it has compacted away.
  await agent(home, 's1', async ({ prompt, stops }) => {
    assert.ok((await prompt('hi')).error)
    assert.equal(stops().length, 0)
  })
  // A profile that cannot be written to: the turn still ends, and this agent remembers the tool.
  await agent(await computer(), 's1', async ({ prompt, stops, children }) => {
    const acp = children.filter(({ command }) => command.includes('acp')).at(-1)
    await rm(acp.env.HERMES_HOME, { recursive: true })
    assert.ok((await prompt('tool')).error)
    assert.ok((await prompt('hi')).error)
    assert.equal(stops().length, 0)
  })
  // A conversation whose tools ran before that was noted.
  await agent(await computer(), 'replays', async ({ prompt, stops }) => {
    assert.ok((await prompt('hi')).error)
    assert.equal(stops().length, 0)
  })
})

// Like OpenCode, a resumed session that lost its model's provider comes back on the default.
// A prompt answers with the model it ran on; `list a,b` changes what the agent offers.
const goneModelAgent = ({ id = 'model', offered = ['ds/flash', 'go/glm'] } = {}) => `
const rl = require('node:readline').createInterface({ input: process.stdin })
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
let offered = ${JSON.stringify(offered)}
let model = 'ds/flash'
const configOptions = () => [{ id: '${id}', name: 'Model', category: 'model', type: 'select',
  currentValue: model, options: offered.map((value) => ({ value, name: value })) },
  { id: 'effort', name: 'Effort', category: 'thought_level', type: 'select',
    currentValue: 'effort of ' + model, options: [] }]
rl.on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  const reply = (result) => send({ jsonrpc: '2.0', id: m.id, result })
  if (m.method === 'session/set_config_option') {
    if (m.params.configId !== '${id}')
      return send({ jsonrpc: '2.0', id: m.id, error: { code: -32602, message: 'unknown option' } })
    if (!offered.includes(m.params.value))
      return send({ jsonrpc: '2.0', id: m.id, error: { code: -32602, message: 'unknown model' } })
    model = m.params.value
  }
  if (m.method === 'session/prompt') {
    const { text } = m.params.prompt.at(-1)
    if (text.startsWith('list ')) {
      offered = text.slice(5).split(',')
      send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's1',
        update: { sessionUpdate: 'config_option_update', configOptions: configOptions() } } })
    }
    return reply({ stopReason: 'end_turn', ranOn: model })
  }
  reply({ sessionId: 's1', configOptions: configOptions() })
})
`

async function resumedWith(model, agent, run, provider = 'dsh') {
  await withShim(
    provider,
    async ({ call, notifications }) => {
      await call('initialize', { protocolVersion: 1 })
      const resumed = await call('session/resume', {
        ...session('Be Nuphos.'),
        sessionId: 's1',
        _meta: { 'ai.nuphos/runtimeDefaults': { model } },
      })
      const say = (text) =>
        call('session/prompt', { sessionId: 's1', prompt: [{ type: 'text', text }] })
      const pick = (configId, value) =>
        call('session/set_config_option', { sessionId: 's1', configId, value })
      await run({ say, pick, notifications, reported: resumed.result.configOptions[0] })
    },
    agent,
  )
}

test('a resumed session whose chosen model is gone does not run the prompt on another', async () => {
  await resumedWith('gone/model', goneModelAgent(), async (at) => {
    const refused = await at.say('hi')
    assert.equal(refused.result, undefined)
    assert.match(refused.error.message, /gone\/model is no longer available/)
    // The choice is what the session still reports, so the default is not recorded over it.
    assert.equal(at.reported.currentValue, 'gone/model')
    assert.equal(
      at.notifications.at(-1).params.update._meta['ai.nuphos/sessionState'].state,
      'idle',
    )

    await at.pick('model', 'go/glm')
    assert.equal((await at.say('hi')).result.ranOn, 'go/glm')
  })
})

test('an empty model list does not count as the chosen model being gone', async () => {
  await resumedWith('go/glm', goneModelAgent({ offered: [] }), async ({ say }) => {
    assert.equal((await say('hi')).result.stopReason, 'end_turn')
  })
})

for (const id of ['model', 'llm'])
  test(`a chosen model listed again is set back before the next prompt, as ${id}`, async () => {
    // Resumed while the list is still loading, so prompts reach the agent and can change it.
    await resumedWith('late/model', goneModelAgent({ id, offered: [] }), async ({ say }) => {
      await say('list ds/flash')
      assert.match((await say('hi')).error.message, /late\/model is no longer available/)
    })
    const agent = goneModelAgent({ id, offered: [] })
    await resumedWith('late/model', agent, async ({ say, notifications }) => {
      await say('list ds/flash,late/model')
      const before = notifications.length
      assert.equal((await say('hi')).result.ranOn, 'late/model')
      const updates = notifications.slice(before).map((message) => message.params.update)
      const settings = updates.find((update) => update.sessionUpdate === 'config_option_update')
      assert.deepEqual(
        settings.configOptions.map((option) => option.currentValue),
        ['late/model', 'effort of late/model'],
      )
    })
  })

test('a returned model the agent will not switch to keeps the prompt refused', async () => {
  const stubborn = goneModelAgent({ offered: [] }).replace(
    '!offered.includes(m.params.value)',
    'true',
  )
  await resumedWith('late/model', stubborn, async ({ say }) => {
    await say('list ds/flash,late/model')
    assert.match((await say('hi')).error.message, /late\/model is no longer available/)
  })
})

test('every prompt queued behind a refused one is answered', async () => {
  await resumedWith('late/model', goneModelAgent({ offered: [] }), async ({ say }) => {
    const [first, ...queued] = await Promise.all(['list ds/flash', 'two', 'three'].map(say))
    assert.equal(first.result.stopReason, 'end_turn')
    for (const reply of queued)
      assert.match(reply.error.message, /late\/model is no longer available/)
  })
})

test('a refused pick of the gone model keeps it held', async () => {
  await resumedWith('gone/model', goneModelAgent(), async ({ say, pick }) => {
    assert.ok((await pick('model', 'gone/model')).error)
    assert.match((await say('hi')).error.message, /gone\/model is no longer available/)
  })
})

test('another pick releases the gone model whatever the model option is called', async () => {
  await resumedWith('gone/model', goneModelAgent({ id: 'llm' }), async ({ say, pick }) => {
    await pick('llm', 'go/glm')
    assert.equal((await say('hi')).result.ranOn, 'go/glm')
  })
})

test('a resumed Pi session saved without its provider’s name is not held', async () => {
  await resumedWith(
    'glm',
    goneModelAgent(),
    async ({ say }) => {
      assert.equal((await say('hi')).result.stopReason, 'end_turn')
    },
    'pi',
  )
})

test('a refused gone model reads as no model chosen, which every app explains', async () => {
  await resumedWith('gone/model', goneModelAgent(), async ({ say }) => {
    assert.match(
      (await say('hi')).error.message,
      /^Internal error: No model chosen: connect an AI or choose a model/u,
    )
  })
})
