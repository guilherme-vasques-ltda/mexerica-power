import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { agentEnv } from '../image/acp-shim.mjs'
import { piToolImages } from '../image/mexerica/pi-tool-images.mjs'
import turnProfile, {
  checkPiToolless,
  checkPiToollessModel,
  closePiToolless,
  PI_TURN_PROFILE,
  piPlainPrompt,
} from '../image/mexerica/pi-turn-profile.mjs'

const TOOLLESS = { MEXERICA_TOOLLESS_TURN: '1' }
const PLAN = { MEXERICA_PLAN_FIRST: '1' }

/** Loads the extension as Pi does, with the env of the session it asks about. */
function load(t, session) {
  const home = mkdtempSync(join(tmpdir(), 'pi-profile-'))
  const env = agentEnv('pi', { env: session }, { HOME: home, PATH: '/bin' })
  const before = { ...process.env }
  Object.assign(process.env, env)
  const on = {}
  let active = ['bash', 'read']
  turnProfile({
    on: (name, run) => (on[name] = run),
    getAllTools: () =>
      ['bash', 'read', 'write', 'grep', 'codemode', 'mcp__bot__send'].map((name) => ({ name })),
    setActiveTools: (names) => (active = names),
  })
  process.env = before
  t.after(() => rmSync(home, { recursive: true, force: true }))
  return { home, env, on, active: () => active }
}

test('Pi loads the profile before every other extension', (t) => {
  const { env } = load(t, {})
  const settings = JSON.parse(readFileSync(join(env.PI_CODING_AGENT_DIR, 'settings.json'), 'utf8'))
  assert.equal(settings.extensions[0], PI_TURN_PROFILE)
})

test('a toolless session has no tool and a home of its own, gone when it ends', (t) => {
  const { home, env, on, active } = load(t, TOOLLESS)
  assert.ok(on.before_agent_start({}).systemPrompt)
  assert.deepEqual(active(), [])
  for (const toolName of ['bash', 'read', 'mcp__bot__send'])
    assert.equal(on.tool_call({ toolName }).block, true, toolName)
  assert.notEqual(env.PI_CODING_AGENT_DIR, join(home, '.pi', 'agent'))
  closePiToolless(env)
  assert.equal(existsSync(env.PI_CODING_AGENT_DIR), false)
  assert.deepEqual(readdirSync(join(home, '.pi', 'mexerica-toolless')), [])
})

test('a toolless session is new, names no server, and runs only the model asked for', () => {
  const open = (method, mcpServers = []) =>
    checkPiToolless(TOOLLESS, { method, params: { mcpServers } })
  open('session/new')
  assert.throws(() => open('session/load'), /new session/u)
  assert.throws(() => open('session/new', [{ name: 'x' }]), /no MCP servers/u)
  const params = { _meta: { 'ai.nuphos/runtimeDefaults': { model: 'key-a/one' } } }
  const on = (currentValue) => ({ configOptions: [{ id: 'model', currentValue }] })
  checkPiToollessModel(TOOLLESS, params, on('key-a/one'))
  assert.throws(() => checkPiToollessModel(TOOLLESS, params, on('key-b/two')), /does not offer/u)
  checkPiToollessModel({}, params, on('key-b/two'))
})

test('a text to answer is never a command of Pi', () => {
  const ask = (text) => ({ method: 'session/prompt', params: { prompt: [{ type: 'text', text }] } })
  const sent = (env, text) => piPlainPrompt(env, ask(text)).params.prompt[0].text
  assert.equal(sent(TOOLLESS, ' /export x').startsWith('/'), false)
  assert.match(sent(TOOLLESS, ' /export x'), /^Message:/u)
  assert.equal(sent(TOOLLESS, 'hello'), 'hello')
  assert.equal(sent({}, '/compact'), '/compact')
})

test('while a plan waits Pi only reads, and a connector still reaches the server', (t) => {
  const { on, active } = load(t, { ...PLAN, NUPHOS_SESSION_ID: 'c1' })
  assert.equal(on.before_agent_start({}), undefined)
  assert.deepEqual(active(), ['read', 'grep', 'mcp__bot__send'])
  for (const toolName of ['bash', 'write', 'codemode'])
    assert.equal(on.tool_call({ toolName }).block, true, toolName)
  for (const toolName of ['read', 'mcp__bot__send'])
    assert.equal(on.tool_call({ toolName }), undefined, toolName)
})

test('any other session keeps its tools, whatever the runtime env says', (t) => {
  assert.deepEqual(load(t, {}).on, {})
  const env = agentEnv('pi', { env: {} }, { HOME: load(t, {}).home, ...TOOLLESS, ...PLAN })
  assert.equal(env.MEXERICA_TOOLLESS_TURN, '')
  assert.equal(env.MEXERICA_PLAN_FIRST, '')
})

test('a picture a connector returns is sent as a picture, never as its text', () => {
  const picture = { type: 'image', data: 'QUJD', mimeType: 'image/png' }
  const message = (content, text) => ({
    method: 'session/update',
    params: {
      update: {
        sessionUpdate: 'tool_call_update',
        content: [{ type: 'content', content: { type: 'text', text } }],
        rawOutput: { content },
      },
    },
  })
  const { content } = piToolImages(message([picture], JSON.stringify([picture]))).params.update
  assert.deepEqual(content, [{ type: 'content', content: picture }])
  const plain = message([{ type: 'text', text: 'ok' }], 'ok')
  assert.equal(piToolImages(plain), plain)
})
