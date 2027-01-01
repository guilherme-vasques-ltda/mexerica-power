import assert from 'node:assert/strict'
import test from 'node:test'

import { PLAN_FIRST_TOOLS, mexericaPlanFirst } from '../image/claude-agent-acp/plan-first.mjs'
import { mexericaPlanConfig } from '../image/codex-acp/plan-first.mjs'
import { openCodeSessionPolicy } from '../image/mexerica/opencode-shell.mjs'

const env = { MEXERICA_PLAN_FIRST: '1' }

test('OpenCode only reads while a plan waits, and keeps what was already denied to a read', () => {
  const source = {
    permission: { read: { '*': 'allow', '*.env': 'deny' }, '*': 'allow' },
    agent: { mine: { permission: { bash: 'allow', edit: 'allow' } } },
  }
  const runtime = {
    OPENCODE_CONFIG_CONTENT: JSON.stringify(source),
    MEXERICA_OPENCODE_SHELL: 'ask',
  }
  const policy = openCodeSessionPolicy({ ...runtime }, runtime, ['bot'], true, true)
  const config = JSON.parse(policy.OPENCODE_CONFIG_CONTENT)

  assert.equal(config.experimental.continue_loop_on_deny, true)
  for (const permission of [
    config.permission,
    ...Object.values(config.agent).map((agent) => agent.permission),
  ]) {
    assert.equal(Object.keys(permission)[0], '*')
    assert.equal(permission['*'], 'deny')
    assert.deepEqual(permission.read, { '*': 'allow', '*.env': 'deny' })
    assert.equal(permission['bot_*'], 'ask')
    for (const name of ['bash', 'shell', 'edit', 'webfetch', 'websearch', 'task'])
      assert.equal(permission[name], undefined, name)
  }
})

test('Claude Code has no tool that acts, nor a server the session did not name', () => {
  const options = { tools: ['Bash'], mcpServers: { bot: {}, planted: {} }, env: {} }

  mexericaPlanFirst(options, {
    mcpServers: [{ name: 'bot' }],
    _meta: { claudeCode: { options: { env } } },
  })
  assert.deepEqual(options.tools, PLAN_FIRST_TOOLS)
  assert.deepEqual(Object.keys(options.mcpServers), ['bot'])
  assert.equal(options.settings.disableAllHooks, true)
  const ordinary = { tools: ['Bash'] }

  mexericaPlanFirst(ordinary, {})
  assert.deepEqual(ordinary, { tools: ['Bash'] })
})

test('Codex leaves out the servers of the account', () => {
  const config = { mcp_servers: { bot: { url: 'x' } } }
  const locked = mexericaPlanConfig(
    { 'ai.nuphos/codex': { env } },
    config,
    new Set(['mail', 'bot']),
  )

  assert.deepEqual(locked.mcp_servers, { mail: { enabled: false }, bot: { url: 'x' } })
  // A file nobody may read keeps every command in the sandbox, whatever the rules of Codex allow.
  const { filesystem } = locked.permissions[locked.default_permissions]
  assert.equal(filesystem[':root'], 'read')
  assert.deepEqual(
    Object.keys(filesystem).filter((path) => filesystem[path] === 'deny'),
    [`${process.env.CODEX_HOME ?? '~/.codex'}/auth.json`],
  )
  assert.equal(mexericaPlanConfig({}, config, []), config)
})
