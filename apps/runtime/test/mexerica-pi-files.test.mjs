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
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import {
  attachedMedia,
  frameTimes,
  postedMedia,
  wavDurationMs,
} from '../image/mexerica/file-media.mjs'
import {
  fileMode,
  fileRoute,
  promptIndex,
  providerName,
  withParts,
} from '../image/mexerica/file-payload.mjs'
import { GOOGLE_TERMS, googleRevision } from '../image/mexerica/google-files.mjs'
import { saveConnection, saveGoogleAccess } from '../image/mexerica/pi-connections.mjs'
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
  const list =
    { 'openai-responses': 'input', 'google-generative-ai': 'contents' }[model.api] ?? 'messages'
  const field = list === 'contents' ? 'parts' : 'content'
  const own = (prompt) => (list === 'contents' ? [{ text: prompt }] : prompt)
  const start = (prompt) => handlers.before_agent_start({ prompt }, ctx)
  const request = (prompt, extra = {}) =>
    handlers.before_provider_request(
      { payload: { [list]: [{ role: 'user', [field]: own(prompt) }], ...extra } },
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

test('a file is found as OpenAB names it, right before the person’s text', (t) => {
  const dir = folder(t)
  const files = ['a (1).pdf', 'b).mp4'].map((name) => attach(dir, name, 'x'))
  const links = files.map((path) => `[x](${pathToFileURL(path).href})`).join('')
  assert.deepEqual(
    attachedMedia(`Read them.</metadata>${links}look (now)`).map(({ path }) => path),
    files,
  )
  assert.deepEqual(attachedMedia(`[x](${pathToFileURL(join(dir, 'gone.pdf')).href})`), [])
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

/** What channel_read answers for posts with files, as the server writes it. */
const page = (...posts) => ({
  toolName: 'mcp__nuphos-tools__channel_read',
  input: { channelId: 'c', before: 4, limit: 1 },
  content: [
    {
      type: 'text',
      text: JSON.stringify({
        messages: posts.map(({ type = 'user', paths }) => ({
          sender: { type },
          files: paths.map((path) => ({ name: 'x', path })),
        })),
      }),
    },
  ],
})

test('a file posted in the Agent’s chat is one its person attached, once channel_read brings it', async (t) => {
  const { dir, ctx, handlers, asked, notices, start, request } = await extension(t, {
    model: ASTRA,
  })
  const [first, second] = ['one.pdf', 'two.pdf'].map((name) => attach(dir, name, `%PDF-${name}`))
  const data = (name) => Buffer.from(`%PDF-${name}`).toString('base64')
  const names = () => asked.map(({ files }) => files.map(({ name }) => name))

  start('a wake')
  assert.equal(await request('a wake'), undefined)
  handlers.tool_result(page({ paths: [first] }), ctx)
  assert.ok(JSON.stringify(await request('a wake')).includes(data('one.pdf')))
  // Another post’s file is another question, and one already going is not asked about again.
  handlers.tool_result(page({ paths: [first] }, { paths: [second] }), ctx)
  const both = JSON.stringify(await request('a wake'))
  assert.ok(both.includes(data('one.pdf')) && both.includes(data('two.pdf')))
  assert.match(both, /Attachment 1, .*one\.pdf.*Attachment 2, .*two\.pdf/u)
  assert.deepEqual(names(), [['one.pdf'], ['two.pdf']])
  assert.deepEqual(
    notices.map(({ status }) => status),
    ['completed', 'completed'],
  )
  handlers.agent_settled({}, ctx)
  start('next')
  assert.equal(await request('next'), undefined)
})

test('the files of two posts share one limit, and a model that takes none gets the text', async (t) => {
  const claude = await extension(t, { model: CLAUDE })
  const paths = ['one.pdf', 'two.pdf'].map((name) => attach(claude.dir, name, '%PDF-body'))
  claude.start('a wake')
  for (const path of paths) {
    claude.handlers.tool_result(page({ paths: [path] }), claude.ctx)
    await claude.request('a wake')
  }
  assert.equal(claude.ctx.model.compat.supportsMessageThreads, false)
  assert.equal(claude.asked.length, 1)
  assert.match(JSON.stringify(await claude.request('a wake')), /two\.pdf” was NOT sent.*limit/u)

  const other = await extension(t, { model: MEXERICA })
  const pdf = attach(other.dir, 'deal.pdf', '%PDF-body')
  other.start('a wake')
  other.handlers.tool_result(page({ paths: [pdf] }), other.ctx)
  assert.match(JSON.stringify(await other.request('a wake')), /deal\.pdf\.txt/u)
})

test('only posts of people count, when their files are fetched, and only placed files', (t) => {
  const dir = folder(t)
  const pdf = attach(dir, 'deal.pdf', '%PDF-body')
  const other = join(dir, 'secret.pdf')
  writeFileSync(other, '%PDF-')
  const got = (event) => postedMedia(event).map(({ name }) => name)
  const post = page({ paths: [pdf, other] })

  assert.deepEqual(got(post), ['deal.pdf'])
  assert.deepEqual(got({ ...post, input: { channelId: 'c' } }), ['deal.pdf'])
  assert.deepEqual(got({ ...post, input: { before: 90, limit: 50 } }), [])
  assert.deepEqual(got({ ...post, toolName: 'mcp__other__channel_read' }), [])
  assert.deepEqual(got({ ...post, isError: true }), [])
  assert.deepEqual(got({ ...post, content: [{ type: 'text', text: 'no page' }] }), [])
  assert.deepEqual(got(page({ type: 'agent', paths: [pdf] })), [])
})

/** The same read as Pi makes it since most tools are behind one (MEP-2912). */
const dispatched = ({ input, ...event }, tool = 'channel_read') => ({
  ...event,
  toolName: 'mcp__nuphos_tools__nuphos_tool',
  input: { tool, arguments: input },
})

test('a file counts the same when channel_read runs behind the dispatcher (MEP-3184)', (t) => {
  const dir = folder(t)
  const paths = ['deal.pdf', 'note.wav', 'clip.mp4'].map((name) => attach(dir, name, 'body'))
  const post = page({ paths })
  const got = (event) => postedMedia(event).map(({ name }) => name)

  assert.deepEqual(got(post), ['deal.pdf', 'note.wav', 'clip.mp4'])
  assert.deepEqual(got(dispatched(post)), ['deal.pdf', 'note.wav', 'clip.mp4'])
  assert.deepEqual(got(dispatched({ ...post, input: { before: 90, limit: 50 } })), [])
  assert.deepEqual(got(dispatched(post, 'channel_post')), [])
  assert.deepEqual(got({ ...dispatched(post), isError: true }), [])
  assert.deepEqual(got({ ...dispatched(post), toolName: 'mcp__other__nuphos_tool' }), [])
  // Reading about the tool, and a call that is not one, bring nothing.
  assert.deepEqual(got({ ...dispatched(post), content: [{ type: 'text', text: '{}' }] }), [])
  assert.deepEqual(got({ ...dispatched(post), input: undefined }), [])
})

for (const allow of [true, false])
  test(`a PDF read behind the dispatcher asks first, and ${allow ? 'goes after the yes' : 'stays after the no'}`, async (t) => {
    const made = await extension(t, { model: ASTRA, answer: allow })
    const pdf = attach(made.dir, 'deal.pdf', '%PDF-body')

    made.start('a wake')
    made.handlers.tool_result(dispatched(page({ paths: [pdf] })), made.ctx)
    const sent = JSON.stringify(await made.request('a wake'))

    assert.equal(made.asked.length, 1)
    assert.equal(sent.includes(Buffer.from('%PDF-body').toString('base64')), allow)
  })

/** Sets variables of this process for one test; undefined removes one. */
function variables(t, values) {
  const before = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]))
  const set = (all) => {
    for (const [name, value] of Object.entries(all))
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
  }
  set(values)
  t.after(() => set(before))
}

const MP4 = Buffer.from('\0\0\0\x18ftypisom-video-body')

test('a limit is the one of the app’s own engine, and a video Google does not take whole goes as images', () => {
  const google = fileRoute(GEMINI, { apiKey: true, google: true })
  assert.deepEqual([google.count, google.bytes, google.pages], [1, 14_000_000, 1000])
  const claude = fileRoute(CLAUDE, { apiKey: true })
  assert.deepEqual([claude.count, claude.bytes, claude.pages], [1, 24_000_000, 100])
  const openai = fileRoute(ASTRA, { apiKey: true })
  assert.deepEqual([openai.count, openai.bytes, openai.pages], [4, 25_000_000, Infinity])
  const clip = { kind: 'video', mime: 'video/mp4', size: 1000 }
  assert.equal(fileMode(google, clip), 'file')
  assert.equal(fileMode(google, { ...clip, mime: 'video/quicktime' }), 'frames')
  assert.equal(fileMode(google, { ...clip, size: 15_000_000 }), 'frames')
  assert.equal(fileMode(google, { kind: 'pdf', size: 15_000_000 }), 'file')
  assert.equal(fileMode(claude, clip), 'frames')
})

test('Google gets a file only by the connection, key and team the person declared it for', async (t) => {
  const home = folder(t)
  const dir = join(home, '.pi', 'agent')
  const google = { protocol: 'google', baseUrl: GEMINI.baseUrl, models: [GEMINI.id] }
  const id = saveConnection(dir, { ...google, name: 'Work', key: 'key-one-00' })
  const other = saveConnection(dir, { ...google, name: 'Home', key: 'key-two-00' })
  const declared = (change) =>
    saveGoogleAccess(dir, id, {
      teams: {
        one: {
          status: 'declared',
          termsVersion: GOOGLE_TERMS,
          professional: true,
          adult: true,
          regionEligible: true,
          billingActive: true,
          countryCode: 'BR',
          projectId: 'my-project',
          credentialRevision: googleRevision(dir, id),
          ...change,
        },
      },
    })
  variables(t, { NUPHOS_AGENT_HOME: home, NUPHOS_TEAM_ID: 'one', MEXERICA_GOOGLE_FILES: '1' })
  const made = await extension(t, { model: { ...GEMINI, provider: id } })
  const prompt = promptWith(attach(made.dir, 'deal.pdf', '%PDF-body'))
  const sends = async () => {
    made.start(prompt)
    const sent = JSON.stringify(await made.request(prompt))
    made.handlers.agent_settled({}, made.ctx)
    return sent.includes(Buffer.from('%PDF-body').toString('base64'))
  }
  // The variable that once opened it for every connection no longer does.
  assert.equal(await sends(), false)
  declared()
  assert.equal(await sends(), true)
  for (const change of [
    { status: 'revoked' },
    { termsVersion: 'old' },
    { billingActive: false },
    { adult: undefined },
    { credentialRevision: 'x' },
  ]) {
    declared(change)
    assert.equal(await sends(), false, JSON.stringify(change))
  }
  declared()
  process.env.NUPHOS_TEAM_ID = 'two'
  assert.equal(await sends(), false)
  process.env.NUPHOS_TEAM_ID = 'one'
  made.ctx.model = { ...GEMINI, provider: other }
  assert.equal(await sends(), false)
  made.ctx.model = { ...GEMINI, provider: id }
  saveConnection(dir, { id, models: [GEMINI.id], key: 'key-new-00' })
  assert.equal(await sends(), false)
  assert.equal(made.asked.length, 1)

  // Taken back while the card waits: what the person approved does not go.
  declared()
  made.ctx.ui.confirm = async () => {
    declared({ status: 'revoked' })
    return true
  }
  assert.equal(await sends(), false)
})

test('Stop answers the card before it ends the turn, and no request goes on without the file', async (t) => {
  const made = await extension(t, { model: CLAUDE })
  const prompt = promptWith(attach(made.dir, 'deal.pdf', '%PDF-body'))
  const stop = new AbortController()
  made.ctx.signal = stop.signal
  made.ctx.ui.confirm = async () => {
    setTimeout(() => stop.abort(), 20)
    return false
  }
  made.start(prompt)
  assert.equal(await made.request(prompt), undefined)
  assert.equal(stop.signal.aborted, true)
  assert.deepEqual(made.notices, [])
})

test('a video is read by the app where it runs, and by ffmpeg only when the app cannot', async (t) => {
  const asked = []
  let status = 200
  const app = createServer((req, res) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      asked.push([req.url, req.headers.authorization, req.headers['content-type']])
      assert.deepEqual(Buffer.concat(chunks), MP4)
      const frames =
        req.url === '/frames' ? [{ atMs: 500, data: Buffer.from('jpeg').toString('base64') }] : []
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(status === 200 ? { durationMs: 1000, frames } : { code: 'format' }))
    })
  })
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve))
  t.after(() => app.close())
  variables(t, {
    PATH: '',
    MEXERICA_VIDEO_DECODER: `http://127.0.0.1:${app.address().port}`,
    MEXERICA_VIDEO_DECODER_KEY: 'k',
  })
  const { dir, asked: cards, start, request, handlers, ctx } = await extension(t, { model: CLAUDE })
  const prompt = promptWith(attach(dir, 'clip.mp4', MP4))
  const send = async () => {
    start(prompt)
    const sent = JSON.stringify(await request(prompt))
    handlers.agent_settled({}, ctx)
    return sent
  }
  const sent = await send()
  assert.ok(sent.includes(Buffer.from('jpeg').toString('base64')))
  assert.ok(!sent.includes(MP4.toString('base64')))
  assert.deepEqual(cards[0].files, [{ name: 'clip.mp4', length: '00:01.0', stillImages: 1 }])
  assert.deepEqual(asked, [
    ['/native', 'Bearer k', 'video/mp4'],
    ['/frames', 'Bearer k', 'video/mp4'],
  ])
  status = 422
  assert.match(await send(), /clip\.mp4” was NOT sent to you: its format/u)
  delete process.env.MEXERICA_VIDEO_DECODER
  const unread = await send()
  assert.match(unread, /clip\.mp4” was NOT sent to you: nothing on this computer can read/u)
  assert.match(unread, /only after a yes run .*\/mexerica\/ffmpeg\.mjs/u)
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
