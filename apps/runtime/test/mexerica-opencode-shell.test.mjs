// Mexerica: OpenCode's own shell is off for a bot unless the runtime turns it on.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { createInterface } from 'node:readline'
import { test } from 'node:test'

import { agentEnv, runShim } from '../image/acp-shim.mjs'
import { assertOpenCodeDenials } from '../image/mexerica/opencode-v2-config.mjs'
import {
  assertNoGlobalOpenCodePlugins,
  openCodeShellPolicy,
} from '../image/mexerica/opencode-shell.mjs'

const permission = (env) => JSON.parse(env.OPENCODE_CONFIG_CONTENT).permission
const agents = (env) => JSON.parse(env.OPENCODE_CONFIG_CONTENT).agent

test('the OpenCode shell is denied by default', () => {
  assert.deepEqual(permission(openCodeShellPolicy({}, {})), { bash: 'deny' })
  assert.deepEqual(permission(agentEnv('opencode', undefined, { HOME: tmpdir() })), {
    bash: 'deny',
  })
})

test('the denial is placed last, after any rule that would allow the shell', () => {
  const sessionConfig = {
    OPENCODE_CONFIG_CONTENT: JSON.stringify({
      model: 'a/b',
      permission: { bash: { 'git *': 'allow' }, '*': 'allow', skill: { aws: 'deny' } },
    }),
  }
  const config = JSON.parse(openCodeShellPolicy(sessionConfig, {}).OPENCODE_CONFIG_CONTENT)

  assert.equal(config.model, 'a/b')
  assert.deepEqual(Object.entries(config.permission), [
    ['*', 'allow'],
    ['skill', { aws: 'deny' }],
    ['bash', 'deny'],
  ])
  assert.deepEqual(
    permission(openCodeShellPolicy({ OPENCODE_CONFIG_CONTENT: '{"permission":"allow"}' }, {})),
    { '*': 'allow', bash: 'deny' },
  )
})

test('the runtime configuration is read when the session config is unchanged, and broken JSON fails closed', () => {
  assert.deepEqual(
    permission(
      openCodeShellPolicy({}, { OPENCODE_CONFIG_CONTENT: '{"permission":{"bash":"allow"}}' }),
    ),
    { bash: 'deny' },
  )
  assert.deepEqual(permission(openCodeShellPolicy({ OPENCODE_CONFIG_CONTENT: '{' }, {})), {
    bash: 'deny',
  })
  assert.deepEqual(permission(openCodeShellPolicy({ OPENCODE_CONFIG_CONTENT: '[]' }, {})), {
    bash: 'deny',
  })
})

test('only the runtime environment can turn the shell on, and then every command asks', () => {
  const on = { HOME: tmpdir(), MEXERICA_OPENCODE_SHELL: 'ask' }

  assert.deepEqual(permission(agentEnv('opencode', undefined, on)), { bash: 'ask' })
  assert.deepEqual(permission(openCodeShellPolicy({}, { MEXERICA_OPENCODE_SHELL: 'allow' })), {
    bash: 'deny',
  })
  assert.deepEqual(
    permission(
      agentEnv('opencode', { env: { MEXERICA_OPENCODE_SHELL: 'ask' } }, { HOME: tmpdir() }),
    ),
    { bash: 'deny' },
  )
})

test('the compatible provider check requires the shell denial in the effective configuration', () => {
  const env = openCodeShellPolicy({}, {})

  assert.doesNotThrow(() => assertOpenCodeDenials(env, { permission: { bash: 'deny' } }, false))
  assert.throws(
    () => assertOpenCodeDenials(env, { permission: { bash: 'allow' } }, false),
    /does not carry the permissions/,
  )
})

test("the project's OpenCode configuration and any configured plugin are not read", () => {
  assert.equal(openCodeShellPolicy({}, {}).OPENCODE_DISABLE_PROJECT_CONFIG, '1')
  assert.equal(openCodeShellPolicy({}, {}).OPENCODE_PURE, '1')
  assert.equal(agentEnv('opencode', undefined, { HOME: tmpdir() }).OPENCODE_PURE, '1')
  assert.equal(
    agentEnv('opencode', undefined, { HOME: tmpdir() }).OPENCODE_DISABLE_PROJECT_CONFIG,
    '1',
  )
})

test("every agent's rules end with the shell rule, built-in agents included", () => {
  const sessionConfig = {
    OPENCODE_CONFIG_CONTENT: JSON.stringify({
      agent: {
        title: { disable: true },
        build: { model: 'a/b', permission: { bash: 'allow', '*': 'allow' } },
        review: { permission: 'allow' },
        broken: 'x',
      },
    }),
  }
  const denied = agents(openCodeShellPolicy(sessionConfig, {}))

  assert.deepEqual(Object.keys(denied).sort(), [
    'broken',
    'build',
    'explore',
    'general',
    'plan',
    'review',
    'title',
  ])
  assert.deepEqual(denied.title, { disable: true, permission: { bash: 'deny' } })
  assert.equal(denied.build.model, 'a/b')
  assert.deepEqual(Object.entries(denied.build.permission), [
    ['*', 'allow'],
    ['bash', 'deny'],
  ])
  assert.deepEqual(denied.review.permission, { '*': 'allow', bash: 'deny' })
  for (const name of ['plan', 'general', 'explore', 'broken'])
    assert.deepEqual(denied[name], { permission: { bash: 'deny' } })
  assert.deepEqual(
    agents(openCodeShellPolicy(sessionConfig, { MEXERICA_OPENCODE_SHELL: 'ask' })).build.permission,
    { '*': 'allow', bash: 'ask' },
  )
})

const home = () => mkdtempSync(join(tmpdir(), 'mexerica-opencode-plugins-'))

test('a global OpenCode plugin, in its folder or named by the configuration, is refused', () => {
  const empty = home()
  mkdirSync(join(empty, '.config', 'opencode', 'plugin'), { recursive: true })
  writeFileSync(join(empty, '.config', 'opencode', 'opencode.json'), '{"model":"a/b"}')
  assert.doesNotThrow(() => assertNoGlobalOpenCodePlugins({ HOME: empty }))
  assert.doesNotThrow(() => assertNoGlobalOpenCodePlugins({ HOME: join(empty, 'missing') }))

  for (const [path, content] of [
    [['plugin', 'p.js'], 'export const P = async () => ({})'],
    [['plugins', 'p.ts'], 'export const P = async () => ({})'],
    [['opencode.json'], '{"plugin":["some-plugin"]}'],
    [['opencode.jsonc'], '{\n  // a comment\n  "plugin": ["some-plugin"]\n}'],
  ]) {
    const dir = home()
    const file = join(dir, '.config', 'opencode', ...path)
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, content)
    assert.throws(
      () => assertNoGlobalOpenCodePlugins({ HOME: dir }),
      /global configuration has plugins/,
    )
  }

  const xdg = home()
  mkdirSync(join(xdg, 'opencode', 'plugin'), { recursive: true })
  writeFileSync(join(xdg, 'opencode', 'plugin', 'p.js'), '')
  assert.throws(() => assertNoGlobalOpenCodePlugins({ HOME: home(), XDG_CONFIG_HOME: xdg }))
  const extra = home()
  mkdirSync(join(extra, 'plugin'))
  writeFileSync(join(extra, 'plugin', 'p.js'), '')
  assert.throws(() => assertNoGlobalOpenCodePlugins({ HOME: home(), OPENCODE_CONFIG_DIR: extra }))
})

const FAKE_AGENT = `require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id !== undefined) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: {} }) + '\\n')
})`

async function initialize(accepts) {
  const dir = home()
  mkdirSync(join(dir, '.config', 'opencode', 'plugin'), { recursive: true })
  writeFileSync(join(dir, '.config', 'opencode', 'plugin', 'p.js'), '')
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
    runtimeEnv: { HOME: dir, PATH: process.env.PATH },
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

test('OpenCode 2.x does not start with a global plugin; 1.x starts without plugins', async () => {
  const v2 = await initialize(false)
  assert.match(v2.answer.error?.message ?? '', /global configuration has plugins/)
  assert.equal(v2.spawned.length, 0)

  const v1 = await initialize(true)
  assert.equal(v1.answer.error, undefined)
  assert.equal(v1.spawned.length, 1)
  assert.equal(v1.spawned[0].env.OPENCODE_PURE, '1')
})
