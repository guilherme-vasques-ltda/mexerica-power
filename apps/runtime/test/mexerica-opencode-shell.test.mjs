// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Mexerica: OpenCode's own shell is off for a bot unless the runtime turns it on.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { test } from 'node:test'

import { agentEnv } from '../image/acp-shim.mjs'
import { assertOpenCodeDenials } from '../image/mexerica/opencode-v2-config.mjs'
import { openCodePermissions } from '../image/opencode-session.mjs'
import { OPENCODE_MCP_TIMEOUT_MS, openCodeShellPolicy } from '../image/mexerica/opencode-shell.mjs'

const permission = (env) => JSON.parse(env.OPENCODE_CONFIG_CONTENT).permission
// The runtime's own rules for every other tool, with the shell rule in force.
const runtimeRules = (shell) => ({
  ...permission(openCodePermissions({})),
  bash: shell,
  shell,
  execute: 'deny',
  'opencode_session_*': 'deny',
})
const agents = (env) => JSON.parse(env.OPENCODE_CONFIG_CONTENT).agent

test('the OpenCode shell is denied by default', () => {
  assert.deepEqual(permission(openCodeShellPolicy({}, {})), { bash: 'deny', shell: 'deny' })
  // The runtime's own rules ask before edits, web fetches and tools; the shell stays denied.
  const rules = permission(agentEnv('opencode', undefined, { HOME: tmpdir() }))

  assert.deepEqual(rules, runtimeRules('deny'))
  assert.deepEqual(
    [rules.edit, rules.webfetch, rules['nuphos-tools_*'], rules['nuphos-credentials_*']],
    ['ask', 'ask', 'ask', 'ask'],
  )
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
    ['shell', 'deny'],
  ])
  assert.deepEqual(
    permission(openCodeShellPolicy({ OPENCODE_CONFIG_CONTENT: '{"permission":"allow"}' }, {})),
    { '*': 'allow', bash: 'deny', shell: 'deny' },
  )
})

test('the runtime configuration is read when the session config is unchanged, and broken JSON fails closed', () => {
  assert.deepEqual(
    permission(
      openCodeShellPolicy({}, { OPENCODE_CONFIG_CONTENT: '{"permission":{"bash":"allow"}}' }),
    ),
    { bash: 'deny', shell: 'deny' },
  )
  assert.deepEqual(permission(openCodeShellPolicy({ OPENCODE_CONFIG_CONTENT: '{' }, {})), {
    bash: 'deny',
    shell: 'deny',
  })
  assert.deepEqual(permission(openCodeShellPolicy({ OPENCODE_CONFIG_CONTENT: '[]' }, {})), {
    bash: 'deny',
    shell: 'deny',
  })
})

test('only the runtime environment can turn the shell on, and then every command asks', () => {
  const on = { HOME: tmpdir(), MEXERICA_OPENCODE_SHELL: 'ask' }

  assert.deepEqual(permission(agentEnv('opencode', undefined, on)), runtimeRules('ask'))
  assert.deepEqual(permission(openCodeShellPolicy({}, { MEXERICA_OPENCODE_SHELL: 'allow' })), {
    bash: 'deny',
    shell: 'deny',
  })
  assert.deepEqual(
    permission(
      agentEnv('opencode', { env: { MEXERICA_OPENCODE_SHELL: 'ask' } }, { HOME: tmpdir() }),
    ),
    runtimeRules('deny'),
  )
})

test('the compatible provider check requires the shell denial in the effective configuration', () => {
  const env = openCodeShellPolicy({}, {})

  assert.doesNotThrow(() =>
    assertOpenCodeDenials(env, { permission: { bash: 'deny', shell: 'deny' } }, false),
  )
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
  assert.deepEqual(denied.title, { disable: true, permission: { bash: 'deny', shell: 'deny' } })
  assert.equal(denied.build.model, 'a/b')
  assert.deepEqual(Object.entries(denied.build.permission), [
    ['*', 'allow'],
    ['bash', 'deny'],
    ['shell', 'deny'],
  ])
  assert.deepEqual(denied.review.permission, { '*': 'allow', bash: 'deny', shell: 'deny' })
  for (const name of ['plan', 'general', 'explore', 'broken'])
    assert.deepEqual(denied[name], { permission: { bash: 'deny', shell: 'deny' } })
  assert.deepEqual(
    agents(openCodeShellPolicy(sessionConfig, { MEXERICA_OPENCODE_SHELL: 'ask' })).build.permission,
    { '*': 'allow', bash: 'ask', shell: 'ask' },
  )
})

test('an MCP tool call may outlast an approval card: the timeout is raised, never lowered', () => {
  const timeoutOf = (config) =>
    JSON.parse(
      openCodeShellPolicy({
        OPENCODE_CONFIG_CONTENT: config === undefined ? undefined : JSON.stringify(config),
      }).OPENCODE_CONFIG_CONTENT,
    ).experimental
  assert.equal(OPENCODE_MCP_TIMEOUT_MS > 120_000, true)
  assert.deepEqual(timeoutOf(undefined), { mcp_timeout: OPENCODE_MCP_TIMEOUT_MS })
  assert.deepEqual(timeoutOf({ experimental: { mcp_timeout: 5_000, other: true } }), {
    mcp_timeout: OPENCODE_MCP_TIMEOUT_MS,
    other: true,
  })
  assert.deepEqual(timeoutOf({ experimental: { mcp_timeout: 600_000 } }), { mcp_timeout: 600_000 })
})

test('the shim agents keep the way to the credential counter in their environment', () => {
  const counter = {
    MEXERICA_CREDENTIAL_SOCKET: '/tmp/fake.sock',
    MEXERICA_CREDENTIAL_KEY: 'fake-key',
    MEXERICA_CREDENTIAL_HELPER: '/tmp/fake-helper',
  }

  for (const provider of ['opencode', 'grok'])
    assert.deepEqual(
      Object.fromEntries(
        Object.entries(agentEnv(provider, undefined, { HOME: tmpdir(), ...counter })).filter(
          ([key]) => key in counter,
        ),
      ),
      counter,
    )
})

const sessionPolicy = (config, servers = []) =>
  JSON.parse(
    agentEnv(
      'opencode',
      undefined,
      {
        HOME: tmpdir(),
        MEXERICA_OPENCODE_SHELL: 'ask',
        OPENCODE_CONFIG_CONTENT: JSON.stringify(config),
      },
      servers,
    ).OPENCODE_CONFIG_CONTENT,
  )

test('asking never opens denied shell commands, edits or fetches', () => {
  const config = sessionPolicy({
    permission: {
      bash: { 'deploy *': 'deny', 'git *': 'allow' },
      'ed?t': 'deny',
      webfetch: 'deny',
    },
    agent: { review: { permission: { shell: 'allow', edit: 'allow', '*': 'allow' } } },
  })
  for (const rules of [config.permission, config.agent.review.permission]) {
    assert.deepEqual(rules.bash, { '*': 'ask', 'deploy *': 'deny' })
    assert.deepEqual(rules.shell, rules.bash)
    assert.equal(rules.edit, 'deny')
    assert.equal(rules.webfetch, 'deny')
  }
})

test('session MCP tools ask, keeping local denials even with an agent wildcard', () => {
  const config = sessionPolicy(
    {
      permission: { my_server_delete: 'deny', my_server_read: 'allow' },
      agent: { review: { permission: { '*': 'allow' } } },
    },
    ['my.server'],
  )
  for (const rules of [config.permission, config.agent.review.permission]) {
    const keys = Object.keys(rules)
    assert.equal(rules['my_server_*'], 'ask')
    assert.ok(keys.indexOf('my_server_delete') > keys.indexOf('my_server_*'))
    assert.equal(rules.my_server_delete, 'deny')
    assert.ok(keys.indexOf('my_server_read') < keys.indexOf('my_server_*'))
  }
})

test('relinks stale shared paths and leaves private directories intact', (t) => {
  const home = fs.mkdtempSync(join(tmpdir(), 'mexerica-move-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const prepare = () => agentEnv('opencode', { env: { NUPHOS_SESSION_ID: 'move' } }, { HOME: home })
  const link = join(prepare().XDG_DATA_HOME, 'opencode')
  const current = fs.realpathSync(link)
  fs.unlinkSync(link)
  const old = join(home, 'old')
  fs.mkdirSync(old)
  fs.symlinkSync(old, link, 'junction')
  prepare()
  assert.equal(fs.realpathSync(link), current)
  fs.unlinkSync(link)
  fs.mkdirSync(link)
  fs.writeFileSync(join(link, 'notes'), 'mine')
  prepare()
  assert.equal(fs.readFileSync(join(link, 'notes'), 'utf8'), 'mine')
})

// OpenCode 2.x runs the tools from a script and asks about them as `execute`, without saying which.
test('Code Mode is denied last, globally and in every agent, whatever a configuration allows', () => {
  const allow = { execute: 'allow', '*': 'allow' }
  const config = sessionPolicy({
    permission: allow,
    agent: { explore: { permission: allow }, review: { permission: 'allow' } },
  })

  for (const { permission: rules } of [config, ...Object.values(config.agent)])
    assert.deepEqual(Object.entries(rules).at(-1), ['execute', 'deny'])
  assert.deepEqual(Object.keys(config.agent).sort(), [
    'build',
    'explore',
    'general',
    'plan',
    'review',
    'title',
  ])
})

test('OpenCode 2.x starts nothing that runs outside the conversation, whatever a configuration allows', () => {
  const allow = { 'opencode_session_*': 'allow', '*': 'allow' }
  const config = sessionPolicy({
    automations: true,
    permission: allow,
    agent: { explore: { permission: allow }, review: { permission: 'allow' } },
  })

  assert.equal(config.automations, false)
  for (const { permission: rules } of [config, ...Object.values(config.agent)])
    assert.deepEqual(Object.entries(rules).slice(-2), [
      ['opencode_session_*', 'deny'],
      ['execute', 'deny'],
    ])
})

test('the experiments of OpenCode 1.x do not leave Code Mode as the only way to the tools', () => {
  const env = agentEnv('opencode', undefined, {
    HOME: tmpdir(),
    OPENCODE_EXPERIMENTAL: 'true',
    OPENCODE_EXPERIMENTAL_CODE_MODE: 'true',
  })

  assert.equal(env.OPENCODE_EXPERIMENTAL_CODE_MODE, 'false')
})

test('overlapping MCP resource rules do not turn an earlier denial into an approval', () => {
  const config = sessionPolicy(
    {
      permission: { crm_delete: 'deny', 'crm_d*': { private: 'deny' } },
    },
    ['crm'],
  )
  const decisions = Object.entries(config.permission)
    .filter(([key]) => ['crm_*', 'crm_delete', 'crm_d*'].includes(key))
    .map(([, rule]) => (typeof rule === 'string' ? rule : (rule.public ?? rule['*'])))
    .filter(Boolean)
  assert.equal(decisions.at(-1), 'deny')
})

test('a teammate follows the current OpenCode installation even after removal, without moving the owner', (t) => {
  const home = fs.mkdtempSync(join(tmpdir(), 'mexerica-switch-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const prepare = (name, actor) => {
    const env = agentEnv(
      'opencode',
      { env: { NUPHOS_SESSION_ID: 'chat', NUPHOS_SESSION_ACTOR: actor } },
      { HOME: join(home, name), MEXERICA_SESSION_HOMES_ROOT: join(home, 'sessions') },
    )
    return join(env.XDG_DATA_HOME, 'opencode')
  }
  const owner = prepare('first')
  const link = prepare('first', 'guest')
  assert.notEqual(link, owner)
  fs.writeFileSync(join(owner, 'auth.json'), 'first')
  assert.equal(prepare('second', 'guest'), link)
  assert.equal(fs.existsSync(join(link, 'auth.json')), false)
  assert.equal(
    fs.realpathSync(link),
    fs.realpathSync(join(home, 'second', '.local', 'share', 'opencode')),
  )
  fs.rmSync(join(home, 'second'), { recursive: true })
  assert.equal(fs.existsSync(link), false)
  assert.equal(prepare('third', 'guest'), link)
  assert.equal(
    fs.realpathSync(link),
    fs.realpathSync(join(home, 'third', '.local', 'share', 'opencode')),
  )
  assert.equal(fs.readFileSync(join(owner, 'auth.json'), 'utf8'), 'first')
})
