import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { spawn } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import type { ChildProcess } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import type { ExtensionCallResult, ExtensionOp } from '../src/shared/protocol'

const extRoot = resolve(import.meta.dir, '..')
const chromePath = ['chromium', 'google-chrome', 'google-chrome-stable']
  .map((name) => Bun.which(name))
  .find(Boolean)

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': '*',
}
const PAGES: Record<string, string> = {
  '/panel-page': '<title>Panel page</title><p>panel-text</p>',
  '/other': '<title>Other</title><p>other-text</p>',
}

type Reply = { id?: number; result?: unknown; error?: { message: string } }
type Target = { targetId: string; type: string; url: string }

describe.skipIf(!chromePath)('the side panel after the background restarts', () => {
  const folder = mkdtempSync(join(tmpdir(), 'mexerica-panel-'))
  const pending = new Map<number, (reply: Reply) => void>()
  const results = new Map<string, (result: ExtensionCallResult) => void>()
  let events: ReadableStreamDefaultController<string> | undefined
  let server: ReturnType<typeof Bun.serve>
  let browser: ChildProcess
  let nextId = 0
  let page = ''
  let extension = ''
  let panelTab = 0
  let otherTab = 0
  let panelPage = ''
  const chats: string[] = []
  let answerChat: () => Response | Promise<Response> = () => new Response(null, { status: 500 })
  let handedOn: object | undefined

  const send = <T>(method: string, params: object = {}, sessionId?: string): Promise<T> =>
    new Promise((done, fail) => {
      const id = ++nextId

      pending.set(id, ({ result, error }) =>
        error ? fail(new Error(`${method}: ${error.message}`)) : done(result as T),
      )
      const message = JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })

      ;(browser.stdio[3] as Writable).write(`${message}\0`)
    })

  const inExtension = async <T>(body: string, target = page): Promise<T> => {
    const reply = await send<{ result: { value: T }; exceptionDetails?: object }>(
      'Runtime.evaluate',
      { expression: `(async () => { ${body} })()`, awaitPromise: true, returnByValue: true },
      target,
    )

    if (reply.exceptionDetails) throw new Error(JSON.stringify(reply.exceptionDetails))

    return reply.result.value
  }

  /** Sends a call the way the server does, through the event stream of the panel. */
  const call = (op: ExtensionOp, params: object = {}): Promise<ExtensionCallResult> =>
    new Promise((done) => {
      const callId = crypto.randomUUID()
      const data = { type: 'call', callId, sessionId: 's', agentName: 'Bot', op, params }

      results.set(callId, done)
      events!.enqueue(`data: ${JSON.stringify(data)}\n\n`)
    })

  const worker = async () => {
    const { targetInfos } = await send<{ targetInfos: Target[] }>('Target.getTargets')

    return targetInfos.find((t) => t.type === 'service_worker' && t.url.includes(extension))
  }
  const restartBackground = async () => {
    let running = await worker()

    while (!running) running = await worker()
    const { targetId } = running

    await send('Target.closeTarget', { targetId })
    while ((await worker())?.targetId === targetId) await Bun.sleep(10)
  }
  const answer = async (request: Request): Promise<Response> => {
    const { pathname } = new URL(request.url)
    const json = (value: unknown, status = 200) => Response.json(value, { status, headers: CORS })

    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS })
    if (PAGES[pathname]) {
      return new Response(PAGES[pathname], { headers: { 'content-type': 'text/html' } })
    }
    if (pathname === '/teams') return json({ teams: [{ id: 't1', name: 'Team' }] })
    if (pathname.endsWith('/agent-runtimes')) return json({ runtimes: [] })
    if (handedOn && /^\/agent\/conversations\/[^/]+$/.test(pathname)) return json(handedOn)
    if (pathname === '/agent/conversations/s') {
      return json({ runtimeId: 'r', agentRuntime: 'claude-code', messages: [] })
    }
    if (pathname === '/mexerica-chrome/links') return json({ ok: true })
    if (pathname.endsWith('/events')) {
      const stream = new ReadableStream<string>({
        start(controller) {
          events = controller
          controller.enqueue('data: {"type":"connected"}\n\n')
        },
      })

      return new Response(stream.pipeThrough(new TextEncoderStream()), {
        headers: { ...CORS, 'content-type': 'text/event-stream' },
      })
    }
    if (pathname === '/agent/chat') {
      chats.push(await request.text())

      return answerChat()
    }
    const callId = pathname.split('/results/')[1]

    if (!callId) return json({}, 404)
    results.get(decodeURIComponent(callId))?.((await request.json()) as ExtensionCallResult)

    return json({ ok: true })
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
    const { targetId } = await send<{ targetId: string }>('Target.createTarget', {
      url: `chrome-extension://${extension}/blank.html`,
    })

    page = (await send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true }))
      .sessionId
    const welcomed = () =>
      inExtension<boolean>(
        `return (await chrome.tabs.query({})).some((t) => t.url.endsWith('/onboarding.html'))`,
      ).catch(() => false)

    while (!(await welcomed())) await Bun.sleep(50)
    const base = server.url.origin

    ;[panelTab, otherTab] = await inExtension<[number, number]>(`
      const auth = { token: 'x', serverUrl: '${base}', user: { id: 'u1', email: 'a@example.com' } };
      await chrome.storage.local.set({ 'mexerica.onboarded': true, 'mexerica.auth': auth });
      const { id: windowId, tabs } = await chrome.windows.create({ url: '${base}/panel-page', focused: true });
      const other = await chrome.tabs.create({ windowId, url: '${base}/other', active: true });
      return [tabs[0].id, other.id];`)
    const panel = await send<{ targetId: string }>('Target.createTarget', {
      url: `chrome-extension://${extension}/panel.html?tab=${panelTab}`,
      background: true,
    })

    panelPage = (
      await send<{ sessionId: string }>('Target.attachToTarget', {
        targetId: panel.targetId,
        flatten: true,
      })
    ).sessionId
    while (!events) await Bun.sleep(50)
  }, 40_000)

  afterAll(() => {
    browser?.kill()
    server?.stop(true)
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })

  test('a call without a tab goes to the tab of the panel', async () => {
    expect(await call('look')).toMatchObject({ ok: true, data: { tabId: panelTab } })
    expect(await call('look', { tabId: otherTab })).toMatchObject({ ok: false, code: 'no_tab' })
  }, 20_000)

  test('it still does right after the background restarts, and later', async () => {
    for (const wait of [0, 60, 300, 1500]) {
      await restartBackground()
      await Bun.sleep(wait)
      const calls = await Promise.all([call('look'), call('devtools')])

      for (const result of [...calls, await call('look')]) {
        expect(result).toMatchObject({ ok: true, data: { tabId: panelTab } })
      }
      expect(JSON.stringify(calls)).not.toContain('other-text')
      expect(await call('look', { tabId: otherTab })).toMatchObject({ ok: false, code: 'no_tab' })
    }
  }, 30_000)

  test('a panel that did not say its tab gets no other tab without the yes', async () => {
    const lookWithoutTab = `
      const port = chrome.runtime.connect({ name: 'mexerica-panel' });
      const result = await new Promise((done) => {
        port.onMessage.addListener((m) => m.type === 'call-result' && done(m.result));
        port.postMessage({ type: 'execute-call', call: { callId: 'c', sessionId: 's', op: 'look', params: {} } });
      });
      port.disconnect();
      return result;`

    await inExtension(`await chrome.tabs.update(${otherTab}, { active: true })`)
    const refused = await inExtension<ExtensionCallResult>(lookWithoutTab)

    expect(refused).toMatchObject({ ok: false, code: 'no_tab' })
    expect(JSON.stringify(refused)).not.toContain('-text')
  }, 20_000)

  test('an answer that goes on in another server still shows when this one leaves', async () => {
    const stream = (...frames: object[]) =>
      new Response(frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join(''), {
        headers: { ...CORS, 'content-type': 'text/event-stream' },
      })
    const question = { id: 'q1', role: 'user', parts: [{ type: 'text', text: 'long work' }] }

    chats.length = 0
    answerChat = () => {
      handedOn = { messages: [question], activeRun: { streamId: 'next-server' } }
      answerChat = () => {
        handedOn = undefined

        return stream(
          { type: 'text-start' },
          { type: 'text-delta', delta: 'late answer' },
          { type: 'atlas-turn-complete' },
          { type: 'atlas-stream-done' },
        )
      }

      return stream(
        { type: 'atlas-turn-paused', reason: 'shutdown' },
        { type: 'atlas-stream-done' },
      )
    }
    await pressSend('long work')
    while (chats.length < 2) await Bun.sleep(20)
    await Bun.sleep(300)
    expect(JSON.parse(chats[1]!)).toMatchObject({ resume: true, streamId: 'next-server' })
    expect(
      await inExtension<string>(
        `return document.getElementById('chat-list').textContent`,
        panelPage,
      ),
    ).toContain('late answer')
    expect(await banner()).not.toContain('shutdown')
  }, 20_000)

  const mentionKey = 'mexerica.xMentionPending'
  const saveMention = (id: string) =>
    inExtension(`await chrome.storage.local.set({ '${mentionKey}': [{ id: '${id}', account: '${server.url.origin} u1', payload: {
      replyText: '${id}', ask: 'ask-${id}', pageUrl: 'https://x.com/a/status/1', posts: [], capturedAt: 1,
    } }] })`)
  const mentions = () =>
    inExtension<string[]>(`
      const stored = await chrome.storage.local.get('${mentionKey}');
      return (stored['${mentionKey}'] ?? []).map((m) => m.id);`)
  const banner = () =>
    inExtension<string>(`return document.getElementById('error-banner').textContent`, panelPage)
  const pressSend = (text = '') =>
    inExtension(
      `
      const input = document.getElementById('composer-input');
      if (${JSON.stringify(text)}) input.value = ${JSON.stringify(text)};
      document.getElementById('btn-send').click();`,
      panelPage,
    )
  const refused = () =>
    Response.json(
      { error: { code: 'rate_limited', message: 'limit-reached' } },
      { status: 429, headers: CORS },
    )
  const accepted = () =>
    Response.json({ status: 'queued', streamId: 'q' }, { status: 202, headers: CORS })

  test('a refused X mention is sent once, shows the error and goes again after the next message', async () => {
    chats.length = 0
    answerChat = refused
    await saveMention('m1')
    while (!chats.length) await Bun.sleep(20)
    await Bun.sleep(500)
    expect(chats).toHaveLength(1)
    expect(await banner()).toContain('limit-reached')
    expect(await mentions()).toEqual(['m1'])

    await pressSend('hello')
    while (chats.length < 3) await Bun.sleep(20)
    await Bun.sleep(500)
    expect(chats).toHaveLength(3)
    expect(chats[1]).toContain('hello')
    expect(chats[2]).toContain('ask-m1')

    answerChat = accepted
    await pressSend('again')
    while (chats.length < 4) await Bun.sleep(20)
    await pressSend()
    while ((await mentions()).length) await Bun.sleep(20)
    expect(chats).toHaveLength(5)
    expect(chats[4]).toContain('ask-m1')
    await pressSend()
  }, 20_000)

  test('Stop on an X mention not yet accepted does not send it again', async () => {
    chats.length = 0
    answerChat = () => new Promise<Response>(() => {})
    await saveMention('m2')
    while (!chats.length) await Bun.sleep(20)
    await pressSend()
    await Bun.sleep(500)
    expect(chats).toHaveLength(1)
    expect(await mentions()).toEqual(['m2'])
  }, 20_000)

  /** Whether the extension still has its debugger on the tab. */
  const debugging = () =>
    inExtension<boolean>(`
      return (await chrome.debugger.sendCommand({ tabId: ${panelTab} }, 'Runtime.evaluate', { expression: '1' })
        .catch(() => null)) !== null;`)
  const letsGo = async () => {
    const until = Date.now() + 3000

    while ((await debugging()) && Date.now() < until) await Bun.sleep(20)

    return !(await debugging())
  }

  test('Stop on the Desktop lets go of the tab after the background restarts', async () => {
    expect(await call('devtools')).toMatchObject({ ok: true })
    expect(await debugging()).toBe(true)
    await restartBackground()
    // All the server sends is the call it cuts, which the new background never received.
    events!.enqueue(`data: ${JSON.stringify({ type: 'cancel', callId: crypto.randomUUID() })}\n\n`)
    expect(await letsGo()).toBe(true)
  }, 20_000)
})
