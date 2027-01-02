import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { hostsOf, terminalLogin } from './find.ts'

import type { TestContext } from 'node:test'

function home(t: TestContext, files: Record<string, unknown> = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'terminal-key-'))

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const [name, value] of Object.entries(files)) {
    const file = path.join(dir, name)

    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value))
  }

  return dir
}

test('Claude Code: the variables of the shell, and its settings over them', (t) => {
  const HOME = home(t)

  assert.deepEqual(terminalLogin('claude-code', { HOME, ANTHROPIC_API_KEY: 'sk-a' })?.upstreams, {
    claude: {
      base: 'https://api.anthropic.com',
      key: 'sk-a',
      headers: { 'x-api-key': 'sk-a' },
    },
  })
  const set = home(t, {
    '.claude/settings.json': {
      env: {
        ANTHROPIC_BASE_URL: 'https://gateway.example/anthropic/',
        ANTHROPIC_AUTH_TOKEN: 'token-b',
        ANTHROPIC_MODEL: 'house-model',
        ANTHROPIC_CUSTOM_HEADERS: 'X-Team: red\nX-Env: a:b',
      },
    },
  })
  const login = terminalLogin('claude-code', { HOME: set, ANTHROPIC_API_KEY: 'sk-a' })

  assert.deepEqual(login?.upstreams.claude, {
    base: 'https://gateway.example/anthropic',
    key: 'token-b',
    headers: { 'x-team': 'red', 'x-env': 'a:b', authorization: 'Bearer token-b' },
  })
  assert.deepEqual(login?.env, { ANTHROPIC_MODEL: 'house-model' })
})

test('Claude Code: a reply is asked piece by piece only of the API of Anthropic itself', (t) => {
  const PIECES = 'CLAUDE_CODE_ENABLE_FINE_GRAINED_TOOL_STREAMING'
  const env = { HOME: home(t), ANTHROPIC_API_KEY: 'sk-a' }
  const asked = (more: NodeJS.ProcessEnv) => terminalLogin('claude-code', { ...env, ...more })?.env

  assert.deepEqual(asked({}), { [PIECES]: '1' })
  assert.deepEqual(asked({ [PIECES]: '0' }), { [PIECES]: '0' })
  assert.deepEqual(asked({ ANTHROPIC_BASE_URL: 'https://gateway.example' }), {})
  assert.deepEqual(asked({ ANTHROPIC_BASE_URL: 'https://api.anthropic.com.example' }), {})
})

test('Claude Code: nothing without a key, for a cloud, or for an unsafe address', (t) => {
  const HOME = home(t)
  const key = { HOME, ANTHROPIC_API_KEY: 'sk-a' }

  assert.equal(terminalLogin('claude-code', { HOME }), undefined)
  assert.equal(terminalLogin('claude-code', { ...key, CLAUDE_CODE_USE_BEDROCK: '1' }), undefined)
  for (const ANTHROPIC_BASE_URL of [
    'http://gateway.example',
    'https://user:pass@gateway.example',
    'file:///etc/passwd',
    'nope',
  ])
    assert.equal(terminalLogin('claude-code', { ...key, ANTHROPIC_BASE_URL }), undefined)
  assert.equal(
    terminalLogin('claude-code', { ...key, ANTHROPIC_BASE_URL: 'http://localhost:4000' })?.upstreams
      .claude?.base,
    'http://localhost:4000',
  )
  assert.equal(terminalLogin('claude-code', { HOME, ANTHROPIC_API_KEY: 'a\nb' }), undefined)
})

test('Codex: OpenAI by its variable, or the provider its config chose', (t) => {
  const HOME = home(t)

  assert.deepEqual(terminalLogin('codex', { HOME, OPENAI_API_KEY: 'sk-o' }), {
    upstreams: { codex: { base: 'https://api.openai.com/v1', key: 'sk-o' } },
  })
  const chosen = home(t, {
    '.codex/config.toml': `
model = "big"
model_provider = "house"
[model_providers.house]
base_url = "https://house.example/v1"
env_key = "HOUSE_KEY"
query_params = { api-version = "2026" }
http_headers = { "X-Fixed" = "1" }
env_http_headers = { "X-Team" = "TEAM" }
`,
  })
  const env = { HOME: chosen, OPENAI_API_KEY: 'sk-o', HOUSE_KEY: 'house-1', TEAM: 'red' }

  assert.deepEqual(terminalLogin('codex', env), {
    model: 'big',
    upstreams: {
      codex: {
        base: 'https://house.example/v1',
        key: 'house-1',
        headers: { 'x-fixed': '1', 'x-team': 'red' },
        query: { 'api-version': '2026' },
      },
    },
  })
  // OpenAI's key never goes to the provider chosen there.
  assert.equal(terminalLogin('codex', { ...env, HOUSE_KEY: '' }), undefined)
})

test('Pi: its files and variables, never a command', (t) => {
  const HOME = home(t, {
    '.pi/agent/auth.json': {
      anthropic: { type: 'api_key', key: '$MY_CLAUDE' },
      openai: { type: 'oauth', access: 'x' },
      groq: { type: 'api_key', key: '!cat secret' },
    },
    '.pi/agent/models.json': {
      providers: {
        house: {
          baseUrl: 'https://house.example/v1',
          api: 'openai-completions',
          apiKey: 'house-1',
          headers: { 'x-team': '$TEAM' },
          models: [{ id: 'm1' }, { id: 'm2', baseUrl: 'https://elsewhere.example' }],
          modelOverrides: { m1: { name: 'One', headers: { 'x-own': 'own-1' } } },
        },
      },
    },
    '.pi/agent/settings.json': { defaultProvider: 'house', defaultModel: 'm1', theme: 'x' },
  })
  const login = terminalLogin('pi', {
    HOME,
    MY_CLAUDE: 'sk-a',
    DEEPSEEK_API_KEY: 'sk-d',
    TEAM: 'red',
  })

  assert.deepEqual(Object.keys(login?.upstreams ?? {}).sort(), ['anthropic', 'deepseek', 'house'])
  assert.equal(login?.upstreams.anthropic?.key, 'sk-a')
  assert.deepEqual(login?.upstreams.house?.headers, { 'x-team': 'red' })
  assert.deepEqual(login?.pi?.settings, { defaultProvider: 'house', defaultModel: 'm1' })
  // What is written in the agent's home holds no key and no address of its own.
  assert.deepEqual(login?.pi?.providers.house, {
    api: 'openai-completions',
    models: [{ id: 'm1' }],
    modelOverrides: { m1: { name: 'One' } },
  })
  assert.deepEqual(hostsOf(login!).sort(), [
    'api.anthropic.com',
    'api.deepseek.com',
    'house.example',
  ])
  assert.equal(terminalLogin('pi', { HOME: home(t) }), undefined)
})
