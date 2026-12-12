// Mexerica: OpenCode's own shell is off for a bot unless the runtime turns it on.
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { test } from 'node:test'

import { agentEnv } from '../image/acp-shim.mjs'
import { assertOpenCodeDenials } from '../image/mexerica/opencode-v2-config.mjs'
import { openCodeShellPolicy } from '../image/mexerica/opencode-shell.mjs'

const permission = (env) => JSON.parse(env.OPENCODE_CONFIG_CONTENT).permission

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
