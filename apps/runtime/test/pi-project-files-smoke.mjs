// Mexerica (MEP-2716): a project conversation's turn on the real Pi, through the adapter as the
// Desktop stages it, against a local stub API that asks for tools it was not given.
//   (cd ../desktop && node local-runtime/prepare.mjs --targets linux-x64 --no-openab)
//   PI_ADAPTER=../desktop/build/local-runtime/linux-x64/adapters/pi node --test test/pi-project-files-smoke.mjs
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import test from 'node:test'

const adapter = resolve(process.env.PI_ADAPTER ?? 'missing')
const pi = join(adapter, 'pi/dist/bundle/cli.js')
const OWNER = 'a'.repeat(32)
const PROJECT = `${'b'.repeat(24)}/${'c'.repeat(24)}`

async function turn(t, sessionEnv, choose) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'mexerica-pi-project-')))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }))
  const owner = OWNER
  const project = PROJECT
  const copy = `${root}/data/mexerica-project-copies/${owner}/${project}/shop`
  for (const d of [copy, `${root}/home/.pi/agent`, `${root}/work`])
    mkdirSync(d, { recursive: true })
  writeFileSync(`${copy}/app.js`, 'WORD_IN_THE_COPY\n')
  writeFileSync(`${root}/outside.txt`, 'OUTSIDE_WORD\n')
  const requests = []
  const wanted = [
    ['mcp__mexerica_files__read_file', { repo: 'shop', path: 'app.js' }],
    ['mcp__mexerica_files__read_file', { repo: 'shop', path: '../../../../../outside.txt' }],
    ['bash', { command: `touch ${root}/bash-ran` }],
    ['read', { path: `${root}/outside.txt` }],
  ]
  const api = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      if (!req.url.endsWith('/chat/completions')) return res.writeHead(404).end()
      const r = JSON.parse(body)
      requests.push(r)
      const answered = r.messages.at(-1).role === 'tool'
      const delta = answered
        ? { content: 'done' }
        : {
            tool_calls: wanted.map(([name, args], index) => ({
              index,
              id: 'call_' + index,
              type: 'function',
              function: { name, arguments: JSON.stringify(args) },
            })),
          }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const chunk = (d, f) =>
        `data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', model: 'm', choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`
      res.end(chunk(delta, null) + chunk({}, answered ? 'stop' : 'tool_calls') + 'data: [DONE]\n\n')
    })
  })
  await new Promise((done) => api.listen(0, '127.0.0.1', done))
  writeFileSync(
    `${root}/home/.pi/agent/models.json`,
    JSON.stringify({
      providers: {
        stub: {
          baseUrl: `http://127.0.0.1:${api.address().port}/v1`,
          api: 'openai-completions',
          apiKey: 'x',
          models: [{ id: 'm' }],
        },
      },
    }),
  )
  writeFileSync(
    `${root}/home/.pi/agent/settings.json`,
    JSON.stringify({ defaultProvider: 'stub', defaultModel: 'm' }),
  )
  const child = spawn(process.execPath, [`${adapter}/index.mjs`], {
    cwd: `${root}/work`,
    env: {
      PATH: process.env.PATH,
      HOME: `${root}/home`,
      NUPHOS_AGENT_EXECUTABLE: pi,
      MEXERICA_PROJECT_FOLDERS_FILE: `${root}/data/folders.json`,
      MEXERICA_PROJECT_FOLDERS_OWNER: owner,
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  let err = ''
  child.stderr.on('data', (c) => (err += c))
  t.after(() => {
    child.kill()
    api.close()
  })
  const pending = new Map(),
    permissions = []
  let id = 0
  const send = (m) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n')
  const call = (method, params) =>
    new Promise((resolve, reject) => {
      pending.set(++id, { resolve, reject })
      send({ id, method, params })
    })
  createInterface({ input: child.stdout }).on('line', (line) => {
    let m
    try {
      m = JSON.parse(line)
    } catch {
      return
    }
    if (m.method === 'session/request_permission') {
      const { title, rawInput } = m.params.toolCall
      permissions.push([title, rawInput?.path ?? rawInput?.command])
      const option = m.params.options.find((o) => o.kind === choose)
      return send({
        id: m.id,
        result: {
          outcome: option
            ? { outcome: 'selected', optionId: option.optionId }
            : { outcome: 'cancelled' },
        },
      })
    }
    const p = pending.get(m.id)
    if (p) {
      pending.delete(m.id)
      m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result)
    }
  })
  await call('initialize', { protocolVersion: 1, clientCapabilities: {} })
  const env = { MEXERICA_TOOLLESS_TURN: '1', ...sessionEnv }
  const _meta = { 'ai.nuphos/session': { env, systemPrompt: 'SYSTEM' } }
  const { sessionId } = await call('session/new', { cwd: `${root}/work`, mcpServers: [], _meta })
  const result = await call('session/prompt', {
    sessionId,
    prompt: [{ type: 'text', text: 'Go' }],
    _meta,
  })
  const sent = JSON.stringify(requests)
  return {
    stop: result.stopReason,
    permissions,
    tools: [
      ...new Set(requests.flatMap((r) => (r.tools ?? []).map((t) => t.function.name))),
    ].sort(),
    seen: ['WORD_IN_THE_COPY', 'OUTSIDE_WORD'].filter((w) => sent.includes(w)),
    ran: existsSync(`${root}/bash-ran`),
  }
}

const files = (name) => `mcp__mexerica_files__${name}`
const asked = [
  [files('read_file'), 'app.js'],
  [files('read_file'), '../../../../../outside.txt'],
]
const three = ['list_files', 'read_file', 'search_text'].map(files)
const run = { skip: !existsSync(pi) && 'set PI_ADAPTER to a staged Pi adapter' }

test('a project turn reads its copy with three tools and reaches nothing else', run, async (t) => {
  assert.deepEqual(await turn(t, { MEXERICA_PROJECT_FILES: PROJECT }, 'allow_once'), {
    stop: 'end_turn',
    permissions: asked,
    tools: three,
    seen: ['WORD_IN_THE_COPY'],
    ran: false,
  })
})

test('a call the server refuses reads nothing', run, async (t) => {
  const refused = await turn(t, { MEXERICA_PROJECT_FILES: PROJECT }, 'reject_once')

  assert.deepEqual([refused.permissions, refused.seen], [asked, []])
})

test('a toolless turn that names no project has no tools', run, async (t) => {
  const bare = await turn(t, {}, 'allow_once')

  assert.deepEqual([bare.tools, bare.permissions, bare.seen], [[], [], []])
})
