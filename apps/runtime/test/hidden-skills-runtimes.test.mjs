import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { test } from 'node:test'

import { agentEnv } from '../image/acp-shim.mjs'
import { nuphosCodexSessionConfig } from '../image/codex-acp/session-config.mjs'
import { openCodeSessionConfig } from '../image/opencode-session.mjs'

const runtimeEnv = { PATH: '/usr/bin:/bin', HOME: tmpdir() }
const hidden = { NUPHOS_HIDDEN_SKILLS: 'aws,jira' }

test('Codex turns off the provider skills the conversation has no credential for', () => {
  const kept = { name: 'mine', enabled: false }
  const { skills } = nuphosCodexSessionConfig(
    { skills: { config: [kept] } },
    { 'ai.nuphos/codex': { env: { ...hidden } } },
    runtimeEnv,
  )

  assert.deepEqual(skills, {
    max_context_tokens: 10_000,
    config: [kept, { name: 'aws', enabled: false }, { name: 'jira', enabled: false }],
  })
  // Nothing hidden leaves the catalog settings as they were.
  assert.deepEqual(
    nuphosCodexSessionConfig({}, { 'ai.nuphos/codex': { env: {} } }, runtimeEnv).skills,
    { max_context_tokens: 10_000 },
  )
})

test('OpenCode denies the hidden skills and keeps its own skill rules', () => {
  const config = (env, skills) =>
    JSON.parse(openCodeSessionConfig(env, skills).OPENCODE_CONFIG_CONTENT)

  assert.deepEqual(config({}, 'aws,jira').permission, { skill: { aws: 'deny', jira: 'deny' } })
  assert.deepEqual(
    config(
      { OPENCODE_CONFIG_CONTENT: JSON.stringify({ permission: { bash: 'ask', skill: 'ask' } }) },
      'aws',
    ).permission,
    { bash: 'ask', skill: { '*': 'ask', aws: 'deny' } },
  )
  assert.deepEqual(
    config({ OPENCODE_CONFIG_CONTENT: JSON.stringify({ permission: 'allow' }) }, 'aws').permission,
    { '*': 'allow', skill: { aws: 'deny' } },
  )
  assert.equal(config({}, '').permission, undefined)
  // OpenCode applies the last matching rule: the denials come after the rules they override.
  const ordered = config(
    {
      OPENCODE_CONFIG_CONTENT: JSON.stringify({
        permission: { skill: { aws: 'allow', '*': 'allow' }, '*': 'allow' },
      }),
    },
    'aws',
  ).permission
  assert.deepEqual(Object.entries(ordered), [
    ['*', 'allow'],
    ['skill', { '*': 'allow', aws: 'deny' }],
  ])
  assert.deepEqual(Object.keys(ordered.skill), ['*', 'aws'])
})

test("the OpenCode agent starts with the session's hidden skills denied", () => {
  const env = agentEnv('opencode', { env: { ...hidden } }, runtimeEnv)

  assert.deepEqual(JSON.parse(env.OPENCODE_CONFIG_CONTENT).permission, {
    skill: { aws: 'deny', jira: 'deny' },
  })
  // The list itself stays out of the agent's environment.
  assert.equal(env.NUPHOS_HIDDEN_SKILLS, undefined)
})
