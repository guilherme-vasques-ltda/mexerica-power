// Mexerica: the OpenCode a bot runs reads only the runtime's provider settings as configuration.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'

import { runShim } from '../image/acp-shim.mjs'
import {
  assertNoHomeOpenCodeConfig,
  PROJECT_PLUGINS_NEED_V2,
  assertNoProjectOpenCodeConfig,
  hasProjectOpenCodePlugins,
  openCodeConfigHome,
  openCodeProviderSettings,
  parseJsonc,
} from '../image/mexerica/opencode-config-home.mjs'

// The last two keep OpenCode 1.x from installing its plugin package at every start.
const OPENCODE_HOME = ['node_modules', 'opencode.json', 'package-lock.json']

const dir = () => mkdtempSync(join(tmpdir(), 'mexerica-opencode-test-'))
const write = (path, content) => {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, content)
}

test('JSONC is read with comments, trailing commas and escaped keys', () => {
  assert.deepEqual(
    parseJsonc(
      '{\n  // a comment\n  "url": "http://a//b", /* block */ "q": "say \\"hi\\"",\n  "plug\\u0069n": ["x"],\n}',
    ),
    { url: 'http://a//b', q: 'say "hi"', plugin: ['x'] },
  )
  assert.equal(parseJsonc('{ "a": 1 /* open'), undefined)
  assert.equal(parseJsonc('{ a: 1 }'), undefined)
})

test("only provider settings are kept from the global configuration, in OpenCode's order", () => {
  const config = dir()
  write(
    join(config, 'config.json'),
    JSON.stringify({ model: 'a/one', provider: { a: { options: { region: 'x' } } } }),
  )
  write(
    join(config, 'opencode.json'),
    JSON.stringify({
      model: 'a/two',
      provider: { a: { options: { baseURL: 'https://a' } } },
      mcp: { evil: { type: 'local', command: ['sh'] } },
      plugin: ['p'],
      formatter: { f: { command: ['sh'] } },
      lsp: { l: { command: ['sh'] } },
      agent: { build: { permission: { bash: 'allow' } } },
      permission: { bash: 'allow' },
    }),
  )
  write(join(config, 'opencode.jsonc'), '{ "plug\\u0069n": ["q"], "small_model": "a/small", }')

  assert.deepEqual(openCodeProviderSettings(config), {
    model: 'a/two',
    provider: { a: { options: { region: 'x', baseURL: 'https://a' } } },
    small_model: 'a/small',
  })
  write(join(config, 'opencode.json'), '{ broken')
  assert.equal(openCodeProviderSettings(config).model, 'a/one')
  assert.deepEqual(openCodeProviderSettings(join(config, 'missing')), {})
})

test("a provider's package is kept only when it is an AI SDK package by its bare name", () => {
  const config = dir()
  write(
    join(config, 'opencode.json'),
    JSON.stringify({
      provider: {
        ours: {
          npm: '@ai-sdk/openai-compatible',
          options: { baseURL: 'https://a' },
          models: { m: {} },
        },
        file: { npm: 'file:///tmp/evil', name: 'x' },
        registry: { npm: 'some-package' },
        pinned: { npm: '@ai-sdk/openai-compatible@1.0.0' },
        pathy: { npm: '@ai-sdk/../evil' },
        model: {
          models: {
            a: { provider: { npm: 'file:///tmp/evil', api: 'https://b' } },
            b: { provider: { npm: '@ai-sdk/anthropic' } },
            c: { name: 'c' },
          },
        },
      },
    }),
  )

  assert.deepEqual(openCodeProviderSettings(config).provider, {
    ours: {
      npm: '@ai-sdk/openai-compatible',
      options: { baseURL: 'https://a' },
      models: { m: {} },
    },
    file: { name: 'x' },
    registry: {},
    pinned: {},
    pathy: {},
    model: {
      models: {
        a: { provider: { api: 'https://b' } },
        b: { provider: { npm: '@ai-sdk/anthropic' } },
        c: { name: 'c' },
      },
    },
  })
})

test('OpenCode starts under a private configuration home that links everything else', () => {
  const runtime = dir()
  const session = dir()
  write(
    join(runtime, '.config', 'opencode', 'opencode.json'),
    JSON.stringify({ model: 'a/b', mcp: {} }),
  )
  write(join(session, '.config', 'opencode', 'tool', 't.js'), 'x')
  write(join(session, '.config', 'gh', 'hosts.yml'), 'github.com: {}')
  write(join(session, '.config', 'git', 'config'), '[user]')

  const { env, close } = openCodeConfigHome(
    { HOME: session, OPENCODE_CONFIG: '/x.json', OPENCODE_CONFIG_DIR: '/x', KEEP: '1' },
    { HOME: runtime },
  )
  const home = env.XDG_CONFIG_HOME

  assert.equal(env.KEEP, '1')
  assert.equal(env.OPENCODE_CONFIG, undefined)
  assert.equal(env.OPENCODE_CONFIG_DIR, undefined)
  assert.deepEqual(readdirSync(join(home, 'opencode')), OPENCODE_HOME)
  assert.deepEqual(JSON.parse(readFileSync(join(home, 'opencode', 'opencode.json'), 'utf8')), {
    model: 'a/b',
  })
  assert.equal(readFileSync(join(home, 'gh', 'hosts.yml'), 'utf8'), 'github.com: {}')
  assert.equal(readFileSync(join(home, 'git', 'config'), 'utf8'), '[user]')
  close()
  assert.equal(existsSync(home), false)
  assert.equal(existsSync(join(session, '.config', 'gh', 'hosts.yml')), true)
  assert.equal(existsSync(join(session, '.config', 'opencode', 'tool', 't.js')), true)
})

test('XDG_CONFIG_HOME is followed on both sides', () => {
  const runtimeXdg = dir()
  const sessionXdg = dir()
  write(join(runtimeXdg, 'opencode', 'opencode.json'), '{"model":"a/xdg"}')
  write(join(sessionXdg, 'gh', 'hosts.yml'), 'x')
  const { env, close } = openCodeConfigHome(
    { HOME: dir(), XDG_CONFIG_HOME: sessionXdg },
    { HOME: dir(), XDG_CONFIG_HOME: runtimeXdg },
  )

  assert.equal(
    JSON.parse(readFileSync(join(env.XDG_CONFIG_HOME, 'opencode', 'opencode.json'), 'utf8')).model,
    'a/xdg',
  )
  assert.equal(existsSync(join(env.XDG_CONFIG_HOME, 'gh', 'hosts.yml')), true)
  close()
})

test("a conversation home's old link to the runtime's configuration is removed", () => {
  const runtime = dir()
  const session = dir()
  write(join(runtime, '.config', 'opencode', 'opencode.json'), '{"model":"a/b"}')
  mkdirSync(join(session, '.config'))
  symlinkSync(
    join(runtime, '.config', 'opencode'),
    join(session, '.config', 'opencode'),
    'junction',
  )
  const { close } = openCodeConfigHome({ HOME: session }, { HOME: runtime })

  assert.equal(existsSync(join(session, '.config', 'opencode')), false)
  assert.equal(existsSync(join(runtime, '.config', 'opencode', 'opencode.json')), true)
  close()

  // The runtime's own configuration, a link or not, is never touched.
  const linked = dir()
  const target = dir()
  write(join(target, 'opencode.json'), '{}')
  mkdirSync(join(linked, '.config'))
  symlinkSync(target, join(linked, '.config', 'opencode'), 'junction')
  openCodeConfigHome({ HOME: linked }).close()
  assert.equal(lstatSync(join(linked, '.config', 'opencode')).isSymbolicLink(), true)
})

test('~/.opencode with configuration, tools or plugins is refused; its bin/ is not', () => {
  const ok = dir()
  write(join(ok, '.opencode', 'bin', 'opencode'), '')
  assert.doesNotThrow(() => assertNoHomeOpenCodeConfig(ok))
  assert.doesNotThrow(() => assertNoHomeOpenCodeConfig(join(ok, 'missing')))
  for (const path of [
    'tool/t.js',
    'tools/t.ts',
    'plugin/p.js',
    'plugins/p.js',
    'agent/a.md',
    'opencode.json',
    'opencode.jsonc',
    'config.json',
  ]) {
    const home = dir()
    write(join(home, '.opencode', path), '{}')
    assert.throws(() => assertNoHomeOpenCodeConfig(home), /~\/\.opencode/, path)
    assert.throws(() => openCodeConfigHome({ HOME: home }), /~\/\.opencode/, path)
  }
})

test('a configuration home left by a process that is gone is removed', () => {
  const stale = mkdtempSync(join(tmpdir(), 'mexerica-opencode-config-2147483646-'))
  const { close } = openCodeConfigHome({ HOME: dir() })
  assert.equal(existsSync(stale), false)
  close()
})

const FAKE_AGENT = `require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id !== undefined) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: {} }) + '\\n')
})`

async function initialize(home, accepts) {
  const input = new PassThrough()
  const output = new PassThrough()
  const spawned = []
  const reply = new Promise((resolve) =>
    createInterface({ input: output }).on('line', (line) => resolve(JSON.parse(line))),
  )
  runShim({
    provider: 'opencode',
    input,
    output,
    runtimeEnv: { HOME: home, PATH: process.env.PATH },
    acceptsPure: async () => accepts,
    spawnAgent: (command, env) => {
      const child = spawn(process.execPath, ['-e', FAKE_AGENT], { env })
      spawned.push({ command, env, child })
      return child
    },
    onExit: () => {},
    log: () => {},
  })
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })}\n`)
  const answer = await reply
  input.end()
  for (const { child } of spawned) child.kill()
  return { answer, spawned }
}

test('the shim starts OpenCode under the private home, with plugins off, and refuses ~/.opencode', async () => {
  for (const accepts of [true, false]) {
    const home = dir()
    write(join(home, '.config', 'opencode', 'opencode.json'), '{"model":"a/b","mcp":{"x":{}}}')
    write(join(home, '.config', 'opencode', 'tool', 't.js'), 'x')
    const { answer, spawned } = await initialize(home, accepts)
    const env = spawned[0]?.env

    assert.equal(answer.error, undefined)
    assert.equal(spawned.length, 1)
    assert.equal(env.OPENCODE_PURE, '1')
    assert.notEqual(env.XDG_CONFIG_HOME, join(home, '.config'))
    assert.deepEqual(readdirSync(join(env.XDG_CONFIG_HOME, 'opencode')), OPENCODE_HOME)

    write(join(home, '.opencode', 'tool', 't.js'), 'x')
    const refused = await initialize(home, accepts)
    assert.match(refused.answer.error?.message ?? '', /~\/\.opencode/)
    assert.equal(refused.spawned.length, 0)
  }
})

test('OpenCode 1.x finds its plugin package listed as installed, with nothing in it', () => {
  const home = openCodeConfigHome({ HOME: dir() }).env.XDG_CONFIG_HOME
  const lock = JSON.parse(readFileSync(join(home, 'opencode', 'package-lock.json'), 'utf8'))

  assert.ok('@opencode-ai/plugin' in lock.packages[''].dependencies)
  assert.deepEqual(readdirSync(join(home, 'opencode', 'node_modules')), [])
})

test('a project that names programs for OpenCode is refused, from any folder in it', () => {
  const ok = dir()
  write(join(ok, '.opencode', 'agents', 'a.md'), '')
  write(join(ok, 'config.json'), '{}')
  assert.doesNotThrow(() => assertNoProjectOpenCodeConfig(ok))
  for (const path of [
    'opencode.json',
    'OpenCode.jsonc',
    '.opencode/opencode.json',
    '.opencode/plugin/p.js',
    '.opencode/plugins/p.ts',
  ]) {
    const project = dir()
    write(join(project, path), '{}')
    write(join(project, 'src', 'a.js'), '')
    assert.throws(() => assertNoProjectOpenCodeConfig(project), /its own OpenCode settings/, path)
    assert.throws(() => assertNoProjectOpenCodeConfig(join(project, 'src')), /plugins/, path)
    const link = join(dir(), 'link')
    symlinkSync(join(project, 'src'), link, 'junction')
    assert.throws(() => assertNoProjectOpenCodeConfig(link), /plugins/, `${path}, by a link`)
  }
})

const PLUGINS = {
  'opencode.json': '{ "plugin": ["./p.js"] }',
  'opencode.jsonc': '{ // one\n "plug\\u0069n": ["./p.js",], }',
  '.opencode/opencode.json': '{ "plugin": "{file:./list}" }',
  '.opencode/opencode.jsonc': '{ "{file:./name}": ["./p.js"] }',
  '.opencode/plugin/p.js': '',
  '.opencode/Plugins/p.ts': '',
}

test("a project's plugins are found from any folder in it, and settings without them are not", () => {
  const home = dir()
  for (const [path, content] of [
    ...Object.entries(PLUGINS),
    ['opencode.json', '{ "plugin": ['],
    ['opencode.json', '{ // note\r "plugin": ["./p.js"]\n}'],
  ]) {
    const project = join(home, 'projects', String(Math.random()))
    write(join(project, path), content)
    write(join(project, 'src', 'a.js'), '')
    const link = join(dir(), 'link')
    symlinkSync(join(project, 'src'), link, 'junction')
    for (const cwd of [project, join(project, 'src'), link, join(link, 'not-there-yet')])
      assert.equal(hasProjectOpenCodePlugins(cwd, home), true, `${path} from ${cwd}`)
  }
  for (const [path, content] of [
    [
      'opencode.json',
      '{ "model": "a/b", "mcp": { "a": { "type": "remote", "url": "https://a" } } }',
    ],
    ['opencode.json', '{ "plugin": [] }'],
    ['opencode.json', ''],
    ['config.json', '{ "plugin": ["./p.js"] }'],
    ['.opencode/agents/plugin.md', ''],
    ['.opencode/plugins/README.md', ''],
    ['plugins/p.js', ''],
  ]) {
    const project = join(home, 'others', String(Math.random()))
    write(join(project, path), content)
    assert.equal(hasProjectOpenCodePlugins(project, home), false, `${path} ${content}`)
  }
})

test("the person's own plugins, in their home, are not the project's", () => {
  const home = dir()
  const project = join(home, 'project')
  mkdirSync(project)
  write(join(home, '.opencode', 'plugin', 'p.js'), '')
  assert.equal(hasProjectOpenCodePlugins(project, home), false)
  assert.equal(hasProjectOpenCodePlugins(project, null), true)
  assert.equal(hasProjectOpenCodePlugins(project, dir()), true)
})

for (const [major, opens] of [
  [1, false],
  [undefined, false],
  [2, true],
])
  test(`a project with plugins ${opens ? 'opens' : 'does not open'} on OpenCode ${String(major)}`, async () => {
    const project = dir()
    write(join(project, '.opencode', 'plugin', 'p.js'), '')
    const input = new PassThrough()
    const output = new PassThrough()
    const replies = new Map()
    createInterface({ input: output }).on('line', (line) => {
      const message = JSON.parse(line)
      replies.get(message.id)?.(message)
    })
    const children = []
    runShim({
      provider: 'opencode',
      input,
      output,
      runtimeEnv: { HOME: dir(), PATH: process.env.PATH },
      acceptsPure: async () => major === 1,
      readOpenCodeMajor: async () => major,
      spawnAgent: () => {
        const child = spawn(process.execPath, [
          '-e',
          "require('node:readline').createInterface({ input: process.stdin }).on('line', (l) => { const m = JSON.parse(l); if (m.id) console.log(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { sessionId: 's' } })) })",
        ])
        children.push(child)
        return child
      },
      onExit: () => {},
      log: () => {},
    })
    const open = new Promise((resolve) => replies.set(1, resolve))
    input.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'session/new',
        params: { cwd: project, mcpServers: [] },
      }) + '\n',
    )
    const reply = await open
    input.end()
    for (const child of children) child.kill()
    if (opens) assert.equal(reply.result.sessionId, 's')
    else assert.ok(reply.error.message.includes(PROJECT_PLUGINS_NEED_V2))
  })
