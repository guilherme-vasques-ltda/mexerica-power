import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { spawn } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import type { ChildProcess } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'

const extRoot = resolve(import.meta.dir, '..')
const chromePath = ['chromium', 'google-chrome', 'google-chrome-stable']
  .map((name) => Bun.which(name))
  .find(Boolean)

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': '*',
}
const CHATS = ['berga', 'A', 'B', 'C']

type Reply = { id?: number; result?: unknown; error?: { message: string } }
type PanelState = {
  shell: boolean
  title?: string
  chat: string[]
  runtime?: string
  model?: string
  modelValue?: string
  modelOff?: boolean
  error?: string
}

const modelConfig = (current: string) => ({
  status: 'ready',
  options: [
    {
      id: 'model',
      name: 'Model',
      kind: 'model',
      currentValue: `m-${current}`,
      options: CHATS.map((chat) => ({ value: `m-${chat}`, name: `Model ${chat}` })),
    },
  ],
})

describe.skipIf(!chromePath)('the side panel while the model list loads', () => {
  const folder = mkdtempSync(join(tmpdir(), 'mexerica-panel-models-'))
  const pending = new Map<number, (reply: Reply) => void>()
  let server: ReturnType<typeof Bun.serve>
  let browser: ChildProcess
  let nextId = 0
  let extension = ''
  let blank = ''
  let panel = ''
  let panelTarget = ''

  /** What the pretend server does in the running test. */
  let hasChats = true
  let modelStatus = 200
  let finishedTurns = 0
  let held: { promise: Promise<void>; resolve: () => void } | undefined
  let delay: (pathname: string) => number = () => 0

  const send = <T>(method: string, params: object = {}, sessionId?: string): Promise<T> =>
    new Promise((done, fail) => {
      const id = ++nextId

      pending.set(id, ({ result, error }) =>
        error ? fail(new Error(`${method}: ${error.message}`)) : done(result as T),
      )
      const message = JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })

      ;(browser.stdio[3] as Writable).write(`${message}\0`)
    })

  const evaluate = async <T>(page: string, body: string): Promise<T> => {
    const reply = await send<{ result: { value: T }; exceptionDetails?: object }>(
      'Runtime.evaluate',
      { expression: `(async () => { ${body} })()`, awaitPromise: true, returnByValue: true },
      page,
    )

    if (reply.exceptionDetails) throw new Error(JSON.stringify(reply.exceptionDetails))

    return reply.result.value
  }

  const openTab = async (file: string) => {
    const { targetId } = await send<{ targetId: string }>('Target.createTarget', {
      url: `chrome-extension://${extension}/${file}`,
    })
    const { sessionId } = await send<{ sessionId: string }>('Target.attachToTarget', {
      targetId,
      flatten: true,
    })

    return { targetId, sessionId }
  }

  const openPanel = async () => {
    const tab = await openTab('panel.html')

    panel = tab.sessionId
    panelTarget = tab.targetId
  }

  const state = () =>
    evaluate<PanelState>(
      panel,
      `const chosen = (id) => document.getElementById(id)?.selectedOptions[0]?.textContent;
      const model = document.getElementById('sel-model');
      return {
        shell: Boolean(document.querySelector('.panel-shell')),
        title: document.querySelector('.conv-picker-label')?.textContent,
        chat: [...document.querySelectorAll('.msg-bubble')].map((bubble) => bubble.textContent.trim()),
        runtime: chosen('sel-runtime'),
        model: chosen('sel-model'),
        modelValue: model?.value,
        modelOff: model?.disabled,
        error: document.getElementById('error-banner')?.textContent,
      };`,
    )

  /** Waits for the state, and returns the last one seen when it never comes. */
  const waitFor = async (ready: (now: PanelState) => boolean): Promise<PanelState> => {
    const end = Date.now() + 4000
    let now: PanelState = { shell: false, chat: [] }

    while (Date.now() < end) {
      now = await state().catch(() => now)
      if (ready(now)) break
      await Bun.sleep(20)
    }

    return now
  }

  const holdModels = () => {
    held = Promise.withResolvers<void>()
  }
  const releaseModels = () => {
    held?.resolve()
    held = undefined
  }

  const answer = async (request: Request): Promise<Response> => {
    const { pathname, searchParams } = new URL(request.url)
    const json = (value: unknown, status = 200) => Response.json(value, { status, headers: CORS })
    const stream = (body: ReadableStream<string>) =>
      new Response(body.pipeThrough(new TextEncoderStream()), {
        headers: { ...CORS, 'content-type': 'text/event-stream' },
      })

    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS })
    await Bun.sleep(delay(pathname))
    if (pathname === '/auth/me') return json({ id: 'u1', email: 'a@example.com' })
    if (pathname === '/teams') return json({ teams: [{ id: 't1', name: 'Team' }] })
    if (pathname.endsWith('/berga/chat')) {
      return hasChats ? json({ sessionId: 'berga' }) : json({}, 404)
    }
    if (pathname === '/agent/conversations') {
      const bots = CHATS.slice(1).map((id) => ({ sessionId: id, title: `Bot ${id}` }))

      return json({ conversations: hasChats && searchParams.get('bots') ? bots : [] })
    }
    if (pathname.endsWith('/agent-runtimes')) {
      const runtimes = CHATS.map((id) => ({ id: `rt-${id}`, label: `Runtime ${id}`, online: true }))

      return json({ runtimes })
    }
    if (pathname.endsWith('/model-config')) {
      await held?.promise
      if (modelStatus !== 200) {
        return json({ error: { code: 'x', message: 'model list failed' } }, modelStatus)
      }

      return json(
        modelConfig(/^\/agent\/conversations\/([^/]+)\/model-config$/.exec(pathname)?.[1] ?? 'A'),
      )
    }
    const chat = /^\/agent\/conversations\/([^/]+)$/.exec(pathname)?.[1]

    if (chat) {
      const history = {
        id: `h-${chat}`,
        role: 'assistant',
        parts: [{ type: 'text', text: `history-${chat}` }],
      }

      // The panel reads the chat without its messages when a turn ends.
      const turnEnded = searchParams.get('messages') === 'omit'

      if (turnEnded) finishedTurns += 1

      return json({
        title: chat,
        runtimeId: `rt-${chat}`,
        messages: turnEnded ? [] : [history],
        activeRun: null,
      })
    }
    if (pathname.endsWith('/file-transfers/downloads')) return json({ groups: [] })
    if (pathname === '/mexerica-chrome/links') return json({ ok: true })
    if (pathname.endsWith('/events')) {
      return stream(
        new ReadableStream({
          start: (controller) => controller.enqueue('data: {"type":"connected"}\n\n'),
        }),
      )
    }
    if (pathname === '/agent/chat') {
      return stream(
        new ReadableStream({
          start(controller) {
            for (const frame of [
              { type: 'text-delta', delta: 'the-reply' },
              { type: 'atlas-turn-complete' },
            ]) {
              controller.enqueue(`data: ${JSON.stringify(frame)}\n\n`)
            }
            controller.close()
          },
        }),
      )
    }

    return json({}, 404)
  }

  beforeAll(async () => {
    const dist = join(folder, 'dist')

    cpSync(join(extRoot, 'static'), dist, { recursive: true })
    const build = await Bun.build({
      entrypoints: ['background', 'panel', 'onboarding'].map((name) =>
        join(extRoot, `src/${name}.ts`),
      ),
      outdir: dist,
      target: 'browser',
    })

    expect(build.success).toBe(true)
    const manifest = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'))

    delete manifest.icons
    delete manifest.action.default_icon
    await Bun.write(join(dist, 'manifest.json'), JSON.stringify(manifest))
    await Bun.write(join(dist, 'blank.html'), '<title>Blank</title>')
    server = Bun.serve({ port: 0, hostname: '127.0.0.1', idleTimeout: 0, fetch: answer })
    browser = spawn(
      chromePath as string,
      [
        '--headless=new',
        '--no-sandbox',
        '--no-first-run',
        '--remote-debugging-pipe',
        '--enable-unsafe-extension-debugging',
        `--user-data-dir=${join(folder, 'profile')}`,
        'about:blank',
      ],
      { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] },
    )
    let buffer = ''

    ;(browser.stdio[4] as Readable).on('data', (chunk: Buffer) => {
      buffer += chunk.toString()
      const messages = buffer.split('\0')

      buffer = messages.pop() ?? ''
      for (const message of messages) {
        const reply = JSON.parse(message) as Reply
        const settle = pending.get(Number(reply.id))

        pending.delete(Number(reply.id))
        if (typeof settle === 'function') settle(reply)
      }
    })
    extension = (await send<{ id: string }>('Extensions.loadUnpacked', { path: dist })).id
    blank = (await openTab('blank.html')).sessionId
    const welcomed = () =>
      evaluate<boolean>(
        blank,
        `return (await chrome.tabs.query({})).some((t) => t.url.endsWith('/onboarding.html'))`,
      ).catch(() => false)

    while (!(await welcomed())) await Bun.sleep(50)
  }, 40_000)

  afterAll(() => {
    browser?.kill()
    server?.stop(true)
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })

  beforeEach(async () => {
    hasChats = true
    modelStatus = 200
    finishedTurns = 0
    delay = () => 0
    await evaluate(
      blank,
      `const auth = { token: 'x', serverUrl: '${server.url.origin}', user: { id: 'u1', email: 'a@example.com' } };
      await chrome.storage.local.clear();
      await chrome.storage.local.set({ 'mexerica.onboarded': true, 'mexerica.auth': auth });`,
    )
  })

  afterEach(async () => {
    releaseModels()
    await send('Target.closeTarget', { targetId: panelTarget })
  })

  test('the panel and the history appear first, then the models', async () => {
    holdModels()
    await openPanel()
    const waiting = await waitFor((now) => now.chat.length > 0)

    expect(waiting).toMatchObject({
      shell: true,
      chat: ['history-berga'],
      runtime: 'Runtime berga',
      modelValue: '',
      modelOff: true,
    })
    releaseModels()
    expect(await waitFor((now) => now.modelOff === false)).toMatchObject({
      chat: ['history-berga'],
      runtime: 'Runtime berga',
      model: 'Model berga',
    })
  }, 20_000)

  test('a new chat appears first too', async () => {
    hasChats = false
    holdModels()
    await openPanel()
    expect(await waitFor((now) => now.shell)).toMatchObject({
      shell: true,
      modelValue: '',
      modelOff: true,
    })
    releaseModels()
    // A new chat keeps the default model until the person picks one.
    expect(await waitFor((now) => now.modelOff === false)).toMatchObject({
      modelValue: '',
      modelOff: false,
    })
  }, 20_000)

  test('a message sent before the models arrive stays in the chat with its reply', async () => {
    const conversation = ['history-berga', 'my-question', 'the-reply']

    holdModels()
    await openPanel()
    expect(await waitFor((now) => now.shell)).toMatchObject({ shell: true })
    await evaluate(
      panel,
      `document.getElementById('composer-input').value = 'my-question';
      document.getElementById('btn-send').click();`,
    )
    expect((await waitFor((now) => now.chat.length === 3)).chat).toEqual(conversation)
    // The turn asks for the models again when it ends, so the first answer is out of date.
    while (finishedTurns < 1) await Bun.sleep(20)
    expect((await state()).chat).toEqual(conversation)
    releaseModels()
    expect(await waitFor((now) => now.modelOff === false)).toMatchObject({
      chat: conversation,
      model: 'Model berga',
    })
  }, 20_000)

  test('a model list that fails does not keep the panel closed', async () => {
    modelStatus = 500
    await openPanel()
    expect(await waitFor((now) => now.chat.length > 0)).toMatchObject({
      shell: true,
      chat: ['history-berga'],
      runtime: 'Runtime berga',
      modelValue: '',
      modelOff: true,
      error: '',
    })
  }, 20_000)

  test('switching quickly ends on the last chat, with its runtime and model', async () => {
    const last = { title: 'Bot C', chat: ['history-C'], runtime: 'Runtime C', model: 'Model C' }

    await openPanel()
    await waitFor((now) => now.modelOff === false)
    delay = (path) =>
      (path.includes('/A') ? 400 : path.includes('/B') ? 200 : 60) +
      (path.endsWith('/model-config') ? 100 : 0)
    for (const bot of ['A', 'B', 'A', 'C']) {
      await evaluate(
        panel,
        `[...document.querySelectorAll('.conv-opt')].find((o) => o.textContent.includes('Bot ${bot}')).click()`,
      )
      await Bun.sleep(35)
    }
    expect(await waitFor((now) => now.model === 'Model C')).toMatchObject(last)
    // The late answers of the other chats must change nothing.
    await Bun.sleep(1200)
    expect(await state()).toMatchObject(last)
  }, 20_000)
})
