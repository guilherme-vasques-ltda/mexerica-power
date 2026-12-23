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

  const send = <T>(method: string, params: object = {}, sessionId?: string): Promise<T> =>
    new Promise((done, fail) => {
      const id = ++nextId

      pending.set(id, ({ result, error }) =>
        error ? fail(new Error(`${method}: ${error.message}`)) : done(result as T),
      )
      const message = JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })

      ;(browser.stdio[3] as Writable).write(`${message}\0`)
    })

  const inExtension = async <T>(body: string): Promise<T> => {
    const reply = await send<{ result: { value: T }; exceptionDetails?: object }>(
      'Runtime.evaluate',
      { expression: `(async () => { ${body} })()`, awaitPromise: true, returnByValue: true },
      page,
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
    if (pathname === '/auth/me') return json({ id: 'u1', email: 'a@example.com' })
    if (pathname === '/teams') return json({ teams: [{ id: 't1', name: 'Team' }] })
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
    const auth = { token: 'x', serverUrl: base, user: { id: 'u1', email: 'a@example.com' } }

    ;[panelTab, otherTab] = await inExtension<[number, number]>(`
      await chrome.storage.local.set({ 'mexerica.onboarded': true, 'mexerica.auth': ${JSON.stringify(auth)} });
      const { id: windowId, tabs } = await chrome.windows.create({ url: '${base}/panel-page', focused: true });
      const other = await chrome.tabs.create({ windowId, url: '${base}/other', active: true });
      return [tabs[0].id, other.id];`)
    await send('Target.createTarget', {
      url: `chrome-extension://${extension}/panel.html?tab=${panelTab}`,
      background: true,
    })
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
})
