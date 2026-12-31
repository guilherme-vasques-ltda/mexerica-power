// Mexerica: the web search of OpenCode and Hermes asks the server first, only where one answers for it.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { agentEnv } from '../image/acp-shim.mjs'

const ASKS = { MEXERICA_WEB_SEARCH_ASKS: '1', NUPHOS_SESSION_ID: 'c1' }

function home(t) {
  const dir = mkdtempSync(join(tmpdir(), 'search-asks-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

const openCode = (t, session, config) => {
  const env = agentEnv(
    'opencode',
    { env: session },
    { HOME: home(t), ...(config ? { OPENCODE_CONFIG_CONTENT: JSON.stringify(config) } : {}) },
  )
  const { permission, agent } = JSON.parse(env.OPENCODE_CONFIG_CONTENT)
  const rules = ({ websearch, task }) => [websearch, task]
  return {
    all: rules(permission),
    ...Object.fromEntries(
      Object.entries(agent).flatMap(([name, own]) =>
        own.permission ? [[name, rules(own.permission)]] : [],
      ),
    ),
  }
}

test('OpenCode asks before it searches or starts a helper, which then searches as before', (t) => {
  const found = openCode(t, ASKS)

  for (const name of ['all', 'build', 'plan']) assert.deepEqual(found[name], ['ask', 'ask'], name)
  for (const name of ['general', 'explore']) assert.deepEqual(found[name], ['allow', 'deny'], name)
})

test('a search the person turned off stays off, and an older server changes nothing', (t) => {
  const off = openCode(t, ASKS, {
    permission: { websearch: 'deny', task: 'deny' },
    agent: { mine: { mode: 'subagent' } },
  })

  for (const name of ['all', 'build', 'general', 'mine'])
    assert.deepEqual(off[name], ['deny', 'deny'], name)
  for (const rules of Object.values(openCode(t, { NUPHOS_SESSION_ID: 'c1' })))
    assert.deepEqual(rules, [undefined, undefined])
})

const profile = (t, session) => {
  const { HERMES_HOME } = agentEnv('hermes', { env: session }, { HOME: home(t), PATH: '/bin' })
  return readFileSync(join(HERMES_HOME, 'config.yaml'), 'utf8')
}

test('Hermes runs the hook before its search and page reader, and stops without an answer', (t) => {
  const config = profile(t, ASKS)

  assert.match(config, /^ {4}- matcher: web_search\|web_extract$/mu)
  assert.match(config, /^ {6}fail_closed: true$/mu)
  assert.match(config, /search-asks\.mjs/u)
  assert.doesNotMatch(profile(t, { NUPHOS_SESSION_ID: 'c1' }), /^hooks/mu)
})

/** The command as the profile gives it to Hermes, split on its quotes. */
function hook(t, env) {
  const command = JSON.parse(/^ {6}command: (.*)$/mu.exec(profile(t, ASKS))[1])
  const [file, ...args] = [...command.matchAll(/"([^"]+)"/gu)].map(([, part]) => part)
  return new Promise((resolve) => {
    const child = spawn(file, args, { env, stdio: ['ignore', 'pipe', 'inherit'] })
    let out = ''
    child.stdout.on('data', (chunk) => (out += chunk))
    child.on('close', () => resolve(JSON.parse(out)))
  })
}

test('the hook lets the call run, or stops it, as the server says', async (t) => {
  const seen = []
  let answer = [200, '']
  const server = createServer((request, response) => {
    seen.push([request.url, request.headers.authorization])
    response.writeHead(answer[0]).end(answer[1])
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const credentials = join(home(t), 'credentials')
  mkdirSync(credentials)
  writeFileSync(join(credentials, 'NUPHOS_TOKEN'), 'current\n')
  const env = {
    NUPHOS_BACKEND_URL: `http://127.0.0.1:${server.address().port}/`,
    NUPHOS_TOKEN: 'first',
    NUPHOS_SESSION_ID: 'c1',
    NUPHOS_TEAM_ID: 't1',
    OPENAB_CREDENTIALS_DIR: credentials,
  }

  assert.deepEqual(await hook(t, env), {})
  assert.deepEqual(await hook(t, { ...env, EXA_API_KEY: 'key' }), {})
  const path = '/agent-sessions/c1/teams/t1/chrome-web?search='
  assert.deepEqual(seen, [
    [`${path}free`, 'Bearer current'],
    [`${path}own`, 'Bearer current'],
  ])
  answer = [200, 'Refused']
  assert.deepEqual(await hook(t, env), { action: 'block', message: 'Refused' })
  for (const failed of [
    [500, ''],
    [404, 'Not found'],
  ]) {
    answer = failed
    assert.equal((await hook(t, env)).action, 'block')
  }
  assert.equal((await hook(t, {})).action, 'block')
})
