import { PI_UNSTARTED } from '../image/mexerica/pi-unstarted.mjs'
import { PI_TURN_PROFILE } from '../image/mexerica/pi-turn-profile.mjs'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

import { piAgentDir } from '../image/pi-session.mjs'
import { piMexericaAi } from '../image/mexerica/mexerica-ai.mjs'
import approvals, {
  PI_APPROVALS,
  piApprovalRequest,
  piAsks,
  piToolName,
} from '../image/mexerica/pi-approvals.mjs'
import { PI_FILES } from '../image/mexerica/pi-files.mjs'
import { PI_NOTICES } from '../image/mexerica/pi-notices.mjs'
import { PI_KNOWN_MODELS } from '../image/mexerica/pi-known-models.mjs'

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'mexerica-pi-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('Pi asks before a command, a change, a connector and any tool it does not know', (t) => {
  const cwd = folder(t)
  for (const tool of ['bash', 'powershell', 'edit', 'write', 'codemode', 'mcp__team__send'])
    assert.equal(piAsks(tool, { path: 'a.txt' }, cwd), true, tool)
  assert.equal(piAsks('mcp__nuphos_tools__slack_send_message', {}, cwd), true)
  assert.equal(piAsks('mcp__nuphos_credentials__get_credential', {}, cwd), true)
  assert.equal(piAsks('mcp__nuphos_tools__memory_get', {}, cwd), false)
})

test('Pi reads the folder without asking, and asks outside it, through a link and for secrets', (t) => {
  const root = folder(t)
  const cwd = join(root, 'work')
  mkdirSync(cwd)
  writeFileSync(join(root, 'outside.txt'), '')
  symlinkSync(root, join(cwd, 'link'))
  const asks = (path, tool = 'read') => piAsks(tool, { path }, cwd)

  assert.equal(asks('a.txt'), false)
  assert.equal(asks(undefined, 'ls'), false)
  assert.equal(asks('.env.example'), false)
  assert.equal(asks('..notes'), false)
  for (const path of [
    '../outside.txt',
    '/etc/passwd',
    '~/x',
    '@../outside.txt',
    'link/outside.txt',
  ])
    assert.equal(asks(path), true, path)
  for (const path of ['.env', '.env.local']) assert.equal(asks(path), true, path)
})

test('Pi reads the skills in its own home without asking, and nothing else there', (t) => {
  const home = folder(t)
  const bundle = join(folder(t), 'report')
  const team = join(home, '.agents', 'skills')
  const own = join(home, 'personal-skills', '.claude', 'skills', 'mine')
  for (const dir of [bundle, team, own]) mkdirSync(dir, { recursive: true })
  symlinkSync(bundle, join(team, 'report'))
  const previous = process.env.HOME
  process.env.HOME = home
  t.after(() => (process.env.HOME = previous))
  const asks = (path, tool = 'read') => piAsks(tool, { path }, folder(t))

  assert.equal(asks(join(team, 'report', 'SKILL.md')), false)
  assert.equal(asks(join(own, 'SKILL.md')), false)
  for (const path of [
    join(team, 'report', '..', '..', '..', 'secret.txt'),
    join(team, 'report', '.env'),
    join(home, '.pi', 'agent', 'auth.json'),
    bundle,
  ])
    assert.equal(asks(path), true, path)
  assert.equal(asks(join(own, 'SKILL.md'), 'edit'), true)
})

test('a call runs only after a yes', async () => {
  let handler
  approvals({ on: (name, run) => name === 'tool_call' && (handler = run) })
  const event = { toolName: 'bash', toolCallId: 'c1', input: { command: 'ls' } }
  const answered = (confirm) => handler(event, { cwd: tmpdir(), ui: { confirm } })

  assert.equal(await answered(async () => true), undefined)
  assert.equal((await answered(async () => false)).block, true)
  await assert.rejects(answered(() => Promise.reject(new Error('gone'))))
})

test('the question reaches the backend as the call it is about', () => {
  const ask = (call) => ({
    method: 'session/request_permission',
    params: {
      sessionId: 's1',
      toolCall: {
        toolCallId: 'pi-ui-1',
        rawInput: { title: 'mexerica-approval', message: JSON.stringify(call) },
      },
    },
  })
  const called = (call) => piApprovalRequest(ask(call)).params.toolCall

  assert.deepEqual(called({ id: 'c1', tool: 'bash', input: { command: 'ls' } }), {
    toolCallId: 'c1',
    title: 'ls',
    kind: 'execute',
    status: 'pending',
    rawInput: { command: 'ls' },
  })
  assert.equal(
    called({ id: 'c2', tool: 'mcp__nuphos_tools__meeting_join', input: {} }).title,
    'mcp__nuphos-tools__meeting_join',
  )
  const other = { method: 'session/request_permission', params: { toolCall: { rawInput: {} } } }
  assert.equal(piApprovalRequest(other), other)
  assert.equal(piToolName('mcp__team__send'), 'mcp__team__send')
})

test('every conversation loads the approvals and starts on Mexerica AI unless a model was chosen', async (t) => {
  const home = folder(t)
  const credentials = folder(t)
  const seen = []
  const server = createServer((req, res) => {
    seen.push(req.headers.authorization)
    res.end('{}')
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const env = (session) => ({
    PI_CODING_AGENT_DIR: piAgentDir(home, join(home, session)),
    MEXERICA_AI_RELAY: '1',
    MEXERICA_AI_MODELS: 'mexerica-model,mexerica-fast',
    MEXERICA_AI_IMAGE_MODELS: 'mexerica-fast',
    NUPHOS_BACKEND_URL: `http://127.0.0.1:${server.address().port}`,
    OPENAB_CREDENTIALS_DIR: credentials,
  })
  const first = env('a')
  const { close } = await piMexericaAi(first)
  t.after(close)
  const settings = readJson(join(first.PI_CODING_AGENT_DIR, 'settings.json'))
  const { baseUrl, apiKey, models } = readJson(join(first.PI_CODING_AGENT_DIR, 'models.json'))
    .providers['mexerica-ai']

  assert.deepEqual(settings.extensions, [
    PI_TURN_PROFILE,
    PI_UNSTARTED,
    PI_APPROVALS,
    PI_KNOWN_MODELS,
    PI_FILES,
    PI_NOTICES,
    fileURLToPath(new URL('../image/mexerica/project-files/pi.mjs', import.meta.url)),
  ])
  assert.equal(settings.defaultProvider, 'mexerica-ai')
  assert.equal(settings.defaultModel, 'mexerica-model')
  assert.deepEqual(
    models.map(({ id, input }) => [id, input]),
    [
      ['mexerica-model', undefined],
      ['mexerica-fast', ['text', 'image']],
    ],
  )
  // Each request carries the turn's current permission, which the configuration never holds.
  for (const token of ['turn-1', 'turn-2']) {
    writeFileSync(join(credentials, 'MEXERICA_AI_TOKEN'), token)
    await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}` },
      body: '{}',
    })
    assert.equal(seen.at(-1), `Bearer ${token}`)
  }

  writeFileSync(
    join(home, '.pi', 'agent', 'settings.json'),
    JSON.stringify({ defaultProvider: 'openrouter', defaultModel: 'own' }),
  )
  const second = env('b')
  const own = await piMexericaAi(second)
  t.after(own.close)
  assert.equal(readJson(join(second.PI_CODING_AGENT_DIR, 'settings.json')).defaultModel, 'own')
  assert.equal(await piMexericaAi({ ...second, MEXERICA_AI_MODELS: '' }), undefined)
})
