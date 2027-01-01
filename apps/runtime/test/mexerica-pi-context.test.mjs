import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { createInterface } from 'node:readline'
import { test } from 'node:test'

import { runShim, SESSION_META } from '../image/acp-shim.mjs'
import { nuphosSyncRuntimeSkills } from '../image/runtime-defaults.mjs'

// Stands in for pi-acp: answers with what Pi would read from its agent directory at that moment.
const AGENT = `
const { readFileSync } = require('node:fs')
const read = (name) => {
  try { return readFileSync(process.env.PI_CODING_AGENT_DIR + '/' + name, 'utf8') } catch { return null }
}
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line)
  if (id === undefined) return
  const seen = {
    instructions: read('APPEND_SYSTEM.md'),
    dir: process.env.PI_CODING_AGENT_DIR,
    providers: Object.keys(JSON.parse(read('models.json') ?? '{}').providers ?? {}),
    settings: JSON.parse(read('settings.json')),
    prompt: params?.prompt?.map((part) => part.text),
  }
  console.log(JSON.stringify({ jsonrpc: '2.0', id, result: { sessionId: 's', seen } }))
})
`

function folder(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'mexerica-pi-context-')))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function openPi(t) {
  const home = folder(t)
  const input = new PassThrough()
  const output = new PassThrough()
  const replies = new Map()
  const children = []
  runShim({
    provider: 'pi',
    input,
    output,
    runtimeEnv: {
      HOME: home,
      PATH: process.env.PATH,
      MEXERICA_AI_RELAY: '1',
      OPENAB_CREDENTIALS_DIR: home,
    },
    spawnAgent: (_command, env) => {
      const child = spawn(process.execPath, ['-e', AGENT], { env })
      children.push(child)
      return child
    },
    onExit: () => {},
    log: () => {},
  })
  t.after(() => children.forEach((child) => child.kill('SIGKILL')))
  createInterface({ input: output }).on('line', (line) => {
    const message = JSON.parse(line)
    replies.get(message.id)?.(message)
  })
  let id = 0
  const call = async (method, params) => {
    const reply = new Promise((resolve) => replies.set(++id, resolve))
    input.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    const { result, error } = await reply
    if (error) throw Object.assign(new Error(error.message), error)
    return result.seen
  }
  const open = (method, systemPrompt, env = { NUPHOS_SESSION_ID: 'conversation' }) =>
    call(method, {
      sessionId: method === 'session/new' ? undefined : 's',
      cwd: home,
      mcpServers: [],
      _meta: {
        [SESSION_META]: {
          systemPrompt,
          env: {
            ...env,
            NUPHOS_BACKEND_URL: 'http://127.0.0.1:9',
            MEXERICA_AI_MODELS: 'mexerica-model',
          },
        },
      },
    })
  const prompt = async () =>
    (await call('session/prompt', { sessionId: 's', prompt: [{ type: 'text', text: 'hi' }] }))
      .prompt
  return { call, open, prompt }
}

test("Pi reads the conversation's instructions in its system prompt, and the current ones on each open", async (t) => {
  const { call, open, prompt } = openPi(t)
  await call('initialize', { protocolVersion: 1, clientCapabilities: {} })

  assert.equal((await open('session/new', 'First.')).instructions, 'First.')
  // Not in the first message too, which a summary of the conversation would take away.
  assert.deepEqual(await prompt(), ['hi'])
  assert.equal((await open('session/load', 'Second.')).instructions, 'Second.')
  assert.deepEqual(await prompt(), ['hi'])
  assert.equal((await open('session/load', undefined)).instructions, null)
})

test('the first prompt of a session whose file is gone goes back to a server that sends it again', async (t) => {
  const tells = { NUPHOS_SESSION_ID: 'conversation', MEXERICA_RESENDS_HISTORY: '1' }
  const { call, open, prompt } = openPi(t)
  await call('initialize', { protocolVersion: 1, clientCapabilities: {} })

  // A new session has no history to lose.
  const { dir } = await open('session/new', 'Rules.', tells)
  assert.deepEqual(await prompt(), ['hi'])

  await open('session/load', 'Rules.', tells)
  await assert.rejects(prompt(), { code: -32012 })
  assert.deepEqual(await prompt(), ['hi'])

  // An older server would only show the refusal, so it gets the empty session as before.
  await open('session/load', 'Rules.')
  assert.deepEqual(await prompt(), ['hi'])

  const sessions = join(dir, 'sessions', 'folder')
  const write = (role) =>
    writeFileSync(
      join(sessions, 'date_s.jsonl'),
      `${JSON.stringify({ type: 'message', message: { role } })}\n`,
    )
  mkdirSync(sessions, { recursive: true })
  write('system')
  await open('session/load', 'Rules.', tells)
  await assert.rejects(prompt(), { code: -32012 })

  write('user')
  await open('session/load', 'Rules.', tells)
  assert.deepEqual(await prompt(), ['hi'])
})

test('a conversation opened again in the same process still has Mexerica AI', async (t) => {
  const { call, open } = openPi(t)
  await call('initialize', { protocolVersion: 1, clientCapabilities: {} })

  for (const method of ['session/new', 'session/load', 'session/load'])
    assert.deepEqual((await open(method, 'Hi.')).providers, ['mexerica-ai'], method)
})

test("a session without a home of its own leaves the person's Pi directory alone", async (t) => {
  const { call, open, prompt } = openPi(t)
  await call('initialize', { protocolVersion: 1, clientCapabilities: {} })

  assert.equal((await open('session/new', 'First.', {})).instructions, null)
  assert.match((await prompt())[0], /First\./u)
})

test("Pi is pointed at the workspace's, the team's and then the person's own skills", async (t) => {
  const { call, open } = openPi(t)
  await call('initialize', { protocolVersion: 1, clientCapabilities: {} })
  const { skills } = (await open('session/new', 'Hi.')).settings

  assert.equal(skills.length, 3)
  assert.equal(skills[0], join(process.cwd(), '.agents', 'skills'))
  assert.match(skills[1], /session-homes.*[\\/]\.agents[\\/]skills$/u)
  assert.match(skills[2], /session-homes.*[\\/]personal-skills[\\/]\.claude[\\/]skills$/u)
})

test('personal skills reach an agent behind the shim only when it asks for them', async (t) => {
  const dir = folder(t)
  const script = join(dir, 'sync')
  writeFileSync(
    script,
    '#!/bin/sh\n[ -z "$NUPHOS_RUNTIME_PERSONAL_SKILLS_DIR" ] || mkdir -p "$NUPHOS_RUNTIME_PERSONAL_SKILLS_DIR/.claude/skills/mine"\n',
  )
  chmodSync(script, 0o755)
  const sync = async (name, personalSkills) => {
    const sessionHome = join(dir, name)
    const env = { NUPHOS_RUNTIME_SKILLS_URL: 'https://x', NUPHOS_RUNTIME_SKILLS_TOKEN: 'p.me.1.s' }
    await nuphosSyncRuntimeSkills(
      { _meta: { [SESSION_META]: { env, personalSkills } } },
      { script, sessionHome, workspace: join(dir, 'workspace'), credentialsDir: dir },
    )
    delete globalThis.nuphosRefreshSkills
    try {
      return readdirSync(join(sessionHome, 'personal-skills', '.claude', 'skills'))
    } catch {
      return []
    }
  }

  assert.deepEqual(await sync('pi', true), ['mine'])
  assert.deepEqual(await sync('other', undefined), [])
})
