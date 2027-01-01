import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { attachedMedia, frameTimes, wavDurationMs } from '../image/mexerica/file-media.mjs'
import { fileRoute, promptIndex, providerName, withParts } from '../image/mexerica/file-payload.mjs'
import { piFileMessage } from '../image/mexerica/pi-files.mjs'

const IMAGE = fileURLToPath(new URL('../image', import.meta.url))
const CLAUDE = {
  provider: 'anthropic',
  api: 'anthropic-messages',
  baseUrl: 'https://api.anthropic.com',
  id: 'claude-sonnet-4-6',
  input: ['text', 'image'],
}
const ASTRA = {
  provider: 'openai',
  api: 'openai-responses',
  baseUrl: 'https://api.openai.com/v1',
  id: 'gpt-6.3-astra',
  input: ['text', 'image'],
}
const GEMINI = {
  provider: 'google',
  api: 'google-generative-ai',
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  id: 'gemini-3.1-pro-preview',
  input: ['text', 'image'],
}
const MEXERICA = {
  provider: 'mexerica-ai',
  api: 'openai-completions',
  baseUrl: 'http://127.0.0.1:9/v1',
  id: 'm',
  input: ['text'],
}

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'mexerica-pi-files-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function wav(ms, rate = 8000) {
  const pcm = Math.round((rate * 2 * ms) / 1000)
  const bytes = Buffer.alloc(44 + pcm)
  bytes.write('RIFF', 0)
  bytes.writeUInt32LE(36 + pcm, 4)
  bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(rate, 24)
  bytes.writeUInt32LE(rate * 2, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(pcm, 40)
  return bytes
}

const attach = (dir, name, bytes) => {
  const at = join(dir, `mexerica-attachments-${name.replace(/\W/gu, '')}`, '0')
  mkdirSync(at, { recursive: true })
  writeFileSync(join(at, name), bytes)
  return join(at, name)
}
const promptWith = (...paths) =>
  `look${paths.map((path) => `\n[Context] ${pathToFileURL(path).href}`).join('')}`

/** The extension as the bundle ships it, beside a PDF reader that answers two pages. */
async function extension(t, { model, answer = true, text = 'words', oauth = false }) {
  const dir = folder(t)
  cpSync(join(IMAGE, 'mexerica'), join(dir, 'mexerica'), { recursive: true })
  const reader = join(dir, 'node_modules', 'unpdf')
  mkdirSync(reader, { recursive: true })
  writeFileSync(join(reader, 'package.json'), '{"type":"module","exports":"./index.js"}')
  writeFileSync(
    join(reader, 'index.js'),
    `export const getDocumentProxy = async () => ({ numPages: 2, getPage: async () => ({ cleanup() {}, getTextContent: async () => ({ items: [{ str: ${JSON.stringify(text)} }] }) }) })`,
  )
  const { default: files } = await import(pathToFileURL(join(dir, 'mexerica', 'pi-files.mjs')).href)
  const handlers = {}
  files({ on: (name, run) => (handlers[name] = run) })
  const asked = []
  const notices = []
  const ctx = {
    model: { ...model },
    signal: new AbortController().signal,
    modelRegistry: { isUsingOAuth: () => oauth },
    ui: {
      confirm: async (title, message) => {
        asked.push(JSON.parse(message).input)
        return answer
      },
      notify: (message) => notices.push(JSON.parse(message.slice(message.indexOf('{')))),
    },
  }
  const list = model.api === 'openai-responses' ? 'input' : 'messages'
  const start = (prompt) => handlers.before_agent_start({ prompt }, ctx)
  const request = (prompt, extra = {}) =>
    handlers.before_provider_request(
      { payload: { [list]: [{ role: 'user', content: prompt }], ...extra } },
      ctx,
    )
  return { dir, ctx, handlers, asked, notices, start, request }
}

test('only a file the attachment job placed counts, never a path a message names', (t) => {
  const dir = folder(t)
  const own = attach(dir, 'a b.pdf', '%PDF-')
  const note = attach(dir, 'note.txt', 'x')
  const other = join(dir, 'secret.pdf')
  writeFileSync(other, '%PDF-')
  const found = attachedMedia(promptWith(own, other, note, join(dir, 'gone.pdf')))
  assert.deepEqual(
    found.map(({ name, kind }) => [name, kind]),
    [['a b.pdf', 'pdf']],
  )
})

test('only mono 16-bit WAV has a length, and a video gets at most twelve images', () => {
  assert.equal(wavDurationMs(wav(1500)), 1500)
  const stereo = wav(1000)
  stereo.writeUInt16LE(2, 22)
  assert.throws(() => wavDurationMs(stereo), { code: 'format' })
  assert.deepEqual(frameTimes(500), [250])
  assert.equal(frameTimes(60_000).length, 12)
})

test('a file goes whole only to a provider that takes it, by its own address and an API key', () => {
  const key = { apiKey: true, google: false }
  assert.deepEqual(fileRoute(CLAUDE, key).kinds, { video: 'frames', pdf: 'file' })
  assert.equal(fileRoute(CLAUDE, key).pages, 100)
  assert.deepEqual(fileRoute(ASTRA, key).kinds, { video: 'frames', pdf: 'file', audio: 'file' })
  assert.deepEqual(fileRoute(MEXERICA, key).kinds, {})
  // A connection made with a key has an id of its own.
  const mine = { ...ASTRA, provider: 'key-openai-1a2b3c' }
  assert.deepEqual(fileRoute(mine, key), fileRoute(ASTRA, key))
  assert.equal(providerName(mine), 'OpenAI')
  for (const [model, options] of [
    [{ ...CLAUDE, baseUrl: 'https://proxy.example/v1' }, key],
    [{ ...CLAUDE, baseUrl: 'http://api.anthropic.com' }, key],
    [{ ...ASTRA, id: 'other' }, key],
    [CLAUDE, { apiKey: false }],
    [GEMINI, key],
  ])
    assert.deepEqual(fileRoute(model, options).kinds, { video: 'frames' })
  assert.deepEqual(fileRoute(GEMINI, { apiKey: true, google: true }).kinds, {
    video: 'file',
    pdf: 'file',
  })
})

test('the file joins the turn’s own message, not a summary that quotes it, and is not cached', () => {
  const cache_control = { type: 'ephemeral' }
  const payload = {
    messages: [
      { role: 'user', content: [{ type: 'text', text: 'hi' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'tool' }] },
      { role: 'user', content: [{ type: 'tool_result', content: 'x', cache_control }] },
    ],
  }
  assert.equal(promptIndex(payload, CLAUDE.api, 'hi'), 0)
  assert.equal(
    promptIndex({ messages: [{ role: 'user', content: 'Summarize: hi' }] }, CLAUDE.api, 'hi'),
    -1,
  )
  const parts = [{ mime: 'application/pdf', data: 'QUJD' }]
  const sent = withParts(payload, CLAUDE.api, 0, parts)
  assert.deepEqual(sent.messages[0].content, [
    {
      type: 'document',
      source: { type: 'base64', media_type: 'application/pdf', data: 'QUJD' },
    },
    { type: 'text', text: 'hi' },
  ])
  assert.doesNotMatch(JSON.stringify(sent), /cache_control/u)
  // What Pi keeps for the session is not touched.
  assert.equal(payload.messages[0].content.length, 1)
  const responses = withParts(
    { input: [{ role: 'user', content: 'hi' }], prompt_cache_key: 'k', store: true },
    ASTRA.api,
    0,
    parts,
  )
  assert.equal(responses.store, false)
  assert.equal(responses.prompt_cache_key, undefined)
})

test('a PDF leaves only after a yes, once per message, in every request of the turn', async (t) => {
  const { dir, ctx, handlers, asked, notices, start, request } = await extension(t, {
    model: CLAUDE,
  })
  const path = attach(dir, 'deal.pdf', '%PDF-body')
  const data = Buffer.from('%PDF-body').toString('base64')
  const prompt = promptWith(path)

  start(prompt)
  assert.equal(ctx.model.compat.supportsMessageThreads, false)
  assert.ok(JSON.stringify(await request(prompt)).includes(data))
  assert.ok(JSON.stringify(await request(prompt)).includes(data))
  assert.deepEqual(asked, [
    {
      provider: 'Anthropic',
      model: CLAUDE.id,
      files: [{ name: 'deal.pdf', pages: 2 }],
      mayCost: true,
    },
  ])
  assert.deepEqual(
    notices.map(({ status }) => status),
    ['completed'],
  )
  // Another destination is another question.
  ctx.model = { ...CLAUDE, id: 'claude-opus-4-6' }
  await request(prompt)
  assert.equal(asked.length, 2)

  handlers.agent_settled({}, ctx)
  start('next')
  assert.equal(await request('next'), undefined)
})

test('after a no the file stays, and the model is told not to read it another way', async (t) => {
  const { dir, notices, start, request } = await extension(t, { model: CLAUDE, answer: false })
  const path = attach(dir, 'deal.pdf', '%PDF-body')
  const prompt = promptWith(path)
  start(prompt)
  const sent = JSON.stringify(await request(prompt))
  assert.ok(!sent.includes(Buffer.from('%PDF-body').toString('base64')))
  assert.match(sent, /NOT sent to you: the person did not approve.*Do not open or read/u)
  assert.equal(notices[0].status, 'failed')
  assert.equal(existsSync(`${path}.txt`), false)
})

test('a model that takes no files gets the PDF text, and a plain notice for the rest', async (t) => {
  const { dir, asked, notices, start, request } = await extension(t, { model: MEXERICA })
  const pdf = attach(dir, 'deal.pdf', '%PDF-body')
  const prompt = promptWith(pdf, attach(dir, 'talk.wav', wav(1000)), attach(dir, 'clip.mp4', 'x'))
  start(prompt)
  const sent = JSON.stringify(await request(prompt))
  assert.equal(asked.length, 0)
  assert.match(sent, /deal\.pdf\.txt/u)
  assert.match(readFileSync(`${pdf}.txt`, 'utf8'), /--- Page 2 ---\nwords/u)
  assert.match(sent, /talk\.wav.*NOT sent.*clip\.mp4.*NOT sent/u)
  assert.match(notices[0].text, /deal\.pdf: .*\ntalk\.wav: .*\nclip\.mp4: /u)
})

test('a scan, a broken file and one over the limit are each told, never dropped', async (t) => {
  const { dir, start, request, asked } = await extension(t, { model: CLAUDE, text: ' ' })
  const files = ['one.pdf', 'two.pdf'].map((name) => attach(dir, name, '%PDF-body'))
  const prompt = promptWith(...files, attach(dir, 'bad.pdf', 'nothing'))
  start(prompt)
  const sent = JSON.stringify(await request(prompt))
  assert.deepEqual(
    asked[0].files.map(({ name }) => name),
    ['one.pdf'],
  )
  assert.match(sent, /two\.pdf” was NOT sent to you: it is over the limit.*may be a scan/u)
  assert.match(sent, /bad\.pdf” was NOT sent to you: its format/u)
})

test('after the provider refuses a file, the next message goes on with its text', async (t) => {
  const { dir, ctx, handlers, asked, notices, start, request } = await extension(t, {
    model: CLAUDE,
  })
  const prompt = promptWith(attach(dir, 'deal.pdf', '%PDF-body'))
  const fail = async (errorMessage) => {
    start(prompt)
    await request(prompt)
    handlers.message_end({ message: { role: 'assistant', stopReason: 'error', errorMessage } }, ctx)
    handlers.agent_settled({}, ctx)
  }
  await fail('400 API key not valid')
  await fail('400 {"message":"file not accepted"}')
  assert.equal(notices.at(-1).status, 'failed')
  start(prompt)
  assert.match(JSON.stringify(await request(prompt)), /already refused.*deal\.pdf\.txt/u)
  assert.equal(asked.length, 2)
})

test('the question and the notices reach the backend as the call they are about', async (t) => {
  const other = { method: 'session/update', params: { update: { sessionUpdate: 'plan' } } }
  assert.equal(piFileMessage(other), other)

  // Through the shim, with an adapter that relays what the extension says as pi-acp does.
  const dir = folder(t)
  cpSync(IMAGE, join(dir, 'image'), {
    recursive: true,
    filter: (path) => !/node_modules/u.test(path),
  })
  const adapter = join(dir, 'image', 'node_modules', 'pi-acp', 'dist')
  mkdirSync(adapter, { recursive: true })
  writeFileSync(
    join(adapter, 'index.js'),
    `const { createInterface } = require('node:readline')
const write = (o) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...o }) + '\\n')
createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method } = JSON.parse(line)
  if (method !== 'session/prompt') return id === undefined || write({ id, result: method === 'session/new' ? { sessionId: 's1' } : { protocolVersion: 1, agentCapabilities: {} } })
  write({ id: 900, method: 'session/request_permission', params: { sessionId: 's1', options: [], toolCall: { toolCallId: 'pi-ui-1', title: 'mexerica-files', rawInput: { title: 'mexerica-files', message: JSON.stringify({ id: 'f1', input: { model: 'm' } }) } } } })
  write({ method: 'session/update', params: { sessionId: 's1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'mexerica-files-notice:' + JSON.stringify({ id: 'f1', status: 'failed', text: 'why' }) }, _meta: { piAcp: { notify: { level: 'info' } } } } } })
  write({ id, result: { stopReason: 'end_turn' } })
})`,
  )
  const child = spawn(process.execPath, [join(dir, 'image', 'acp-shim.mjs'), 'pi'], {
    cwd: dir,
    env: { PATH: process.env.PATH, HOME: dir },
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  t.after(() => child.kill('SIGKILL'))
  const got = []
  const send = (id, method, params) =>
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
  send(1, 'initialize', { protocolVersion: 1, clientCapabilities: {} })
  for await (const line of createInterface({ input: child.stdout })) {
    const message = JSON.parse(line)
    got.push(message)
    if (message.id === 1) send(2, 'session/new', { cwd: dir, mcpServers: [] })
    if (message.id === 2)
      send(3, 'session/prompt', { sessionId: 's1', prompt: [{ type: 'text', text: 'x' }] })
    if (message.id === 3) break
  }
  const question = got.find(({ method }) => method === 'session/request_permission')
  assert.deepEqual(question.params.toolCall, {
    toolCallId: 'f1',
    title: 'mcp__nuphos-tools__send_attachments',
    kind: 'other',
    status: 'pending',
    rawInput: { model: 'm' },
  })
  const notice = got.find(({ params }) => params?.update?.toolCallId === 'f1')
  assert.equal(notice.params.update.sessionUpdate, 'tool_call')
  assert.equal(notice.params.update.status, 'failed')
  assert.equal(notice.params.update.content[0].content.text, 'why')
})
