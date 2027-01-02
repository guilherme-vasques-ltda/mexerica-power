// Mexerica: the web search of OpenCode and Hermes asks the server first, only where one answers for it.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { PROVIDERS, agentEnv } from '../image/acp-shim.mjs'
import { apply } from '../image/mexerica/dsh-page-asks.mjs'
import { grokTakesPlugins } from '../image/mexerica/search-asks.mjs'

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

test('OpenCode asks before it searches or starts a helper, which has no search of its own', (t) => {
  const found = openCode(t, ASKS)

  for (const name of ['all', 'build', 'plan']) assert.deepEqual(found[name], ['ask', 'ask'], name)
  for (const name of ['general', 'explore']) assert.deepEqual(found[name], ['deny', 'deny'], name)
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
  assert.match(config, /^web:\n {2}keyless_rescue: false$/mu)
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

  // Hermes knows no such names, and would use a free service.
  const unknown = { BRAVE_API_KEY: 'key', PERPLEXITY_API_URL: 'x' }
  assert.deepEqual(await hook(t, { ...env, ...unknown }), {})
  assert.deepEqual(await hook(t, { ...env, EXA_API_KEY: 'key', TAVILY_API_KEY: ' ' }), {})
  const several = { BRAVE_SEARCH_API_KEY: 'key', FIRECRAWL_API_URL: 'x', SEARXNG_URL: 'x' }
  assert.deepEqual(await hook(t, { ...env, ...several }), {})
  const path = '/agent-sessions/c1/teams/t1/chrome-web?search='
  assert.deepEqual(seen, [
    [`${path}free`, 'Bearer current'],
    [`${path}exa`, 'Bearer current'],
    [`${path}brave,firecrawl,searxng`, 'Bearer current'],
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

test('Grok and DeepSeek Harness start with what asks before a page, only where a server answers', (t) => {
  const start = (provider, session) => {
    const env = agentEnv(provider, { env: session }, { HOME: home(t), PATH: '/bin' })
    return PROVIDERS[provider].command(env)
  }

  const [plugin] = start('grok', ASKS).slice(-2)
  const { hooks } = JSON.parse(readFileSync(join(plugin, 'hooks', 'hooks.json'), 'utf8'))
  assert.equal(hooks.PreToolUse[0].matcher, 'web_fetch|WebFetch')
  const [asks] = hooks.PreToolUse[0].hooks
  assert.match(asks.command, /search-asks\.mjs" page \|\| exit 2$/u)
  assert.equal(asks.failClosed, true)
  const patch = readFileSync(start('dsh', ASKS).at(-1), 'utf8')
  assert.match(patch, /file:.*dsh-page-asks\.mjs"$/mu)
  assert.match(patch, /^- id: tool-web\n {2}inject: \[mexericaPageAsks\]$/mu)
  const before = { NUPHOS_SESSION_ID: 'c1' }
  assert.deepEqual(start('grok', before), ['grok', 'agent', '--no-leader', 'stdio'])
  assert.deepEqual(start('dsh', before), ['dsh', '--profile', 'acp'])
})

test('a Grok that takes no plugin is told apart, and none does on Windows', async () => {
  const takes = (run, platform = 'linux') => grokTakesPlugins('grok', {}, run, platform)

  assert.equal(await takes(async () => ({ stdout: '--plugin-dir <DIR>' })), true)
  assert.equal(await takes(async () => ({ stdout: '--plugin-dir <DIR>' }), 'win32'), false)
  assert.equal(await takes(async () => ({ stdout: '--no-leader' })), false)
  assert.equal(await takes(() => Promise.reject(new Error('missing'))), false)
})

test('a page of DeepSeek Harness opens only when the server lets it', async (t) => {
  let refusal = 'Refused'
  const server = createServer((_request, response) => response.end(refusal))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const before = { ...process.env }
  t.after(() => {
    process.env = before
  })
  Object.assign(process.env, {
    NUPHOS_BACKEND_URL: `http://127.0.0.1:${server.address().port}`,
    NUPHOS_TOKEN: 'token',
    NUPHOS_SESSION_ID: 'c1',
    NUPHOS_TEAM_ID: 't1',
  })
  let execute
  const provided = []
  apply({
    on: (_event, listener) => (execute = listener),
    provide: (service) => provided.push(service),
  })
  assert.deepEqual(provided, ['mexericaPageAsks'])
  const run = (name) => execute({ name }, async () => 'ran')

  assert.equal((await run('web_fetch')).content[0].text, 'Refused')
  assert.equal(await run('web_search'), 'ran')
  refusal = ''
  assert.equal(await run('web_fetch'), 'ran')
})

test('the app that loads this file opens with a flag or a link, which is not a file', () => {
  const module = new URL('../image/hermes-session.mjs', import.meta.url).href

  for (const given of ['--updated', 'mexerica://open', '/gone/file.txt']) {
    const code = `process.argv[1] = ${JSON.stringify(given)}; await import(${JSON.stringify(module)})`
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', code],
      { encoding: 'utf8' },
    )

    assert.deepEqual([status, stdout, stderr], [0, '', ''], given)
  }
})
