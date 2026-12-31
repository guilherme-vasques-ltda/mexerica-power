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
}

type Reply = { id?: number; result?: unknown; error?: { message: string } }

const FREE = 'opencode/big-pickle'
const PAID = 'anthropic/claude-opus-5-6'

describe.skipIf(!chromePath)('what may use a model that trains on it', () => {
  const folder = mkdtempSync(join(tmpdir(), 'mexerica-model-choice-'))
  const pending = new Map<number, (reply: Reply) => void>()
  const results = new Map<string, (result: ExtensionCallResult) => void>()
  let events: ReadableStreamDefaultController<string> | undefined
  let server: ReturnType<typeof Bun.serve>
  let browser: ChildProcess
  let nextId = 0
  let page = ''
  let extension = ''
  let panelTab = 0
  let panelPage = ''
  let panelTarget = ''
  const chats: string[] = []
  const links: string[] = []
  /** The model of each conversation; the ones not here run on Claude Code. */
  const models: Record<string, string> = {}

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
  const call = (
    sessionId: string,
    op: ExtensionOp,
    params: object = {},
  ): Promise<ExtensionCallResult> =>
    new Promise((done) => {
      const callId = crypto.randomUUID()
      const data = { type: 'call', callId, sessionId, agentName: 'Bot', op, params }

      results.set(callId, done)
      events!.enqueue(`data: ${JSON.stringify(data)}\n\n`)
    })

  const openPanel = async () => {
    events = undefined
    panelTarget = (
      await send<{ targetId: string }>('Target.createTarget', {
        url: `chrome-extension://${extension}/panel.html?tab=${panelTab}`,
        background: true,
      })
    ).targetId
    panelPage = (
      await send<{ sessionId: string }>('Target.attachToTarget', {
        targetId: panelTarget,
        flatten: true,
      })
    ).sessionId
    while (!events) await Bun.sleep(50)
  }
  const closePanel = () => send('Target.closeTarget', { targetId: panelTarget })
  const answer = async (request: Request): Promise<Response> => {
    const { pathname } = new URL(request.url)
    const json = (value: unknown, status = 200) => Response.json(value, { status, headers: CORS })

    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS })
    if (PAGES[pathname]) {
      return new Response(PAGES[pathname], { headers: { 'content-type': 'text/html' } })
    }
    if (pathname === '/teams') return json({ teams: [{ id: 't1', name: 'Team' }] })
    if (pathname.endsWith('/berga/chat')) return json({ sessionId: 'panel' })
    if (pathname.endsWith('/agent-runtimes')) return json({ runtimes: [] })
    if (pathname === '/agent/conversations') return json({ conversations: [] })
    const chat = /^\/agent\/conversations\/([^/]+)(\/model-config)?$/.exec(pathname)

    if (chat?.[1] === 'hangs') return new Promise<Response>(() => {})
    if (chat?.[2]) {
      if (request.method === 'PATCH') {
        models[chat[1]!] = ((await request.json()) as { value: string }).value
      }

      return json({
        status: 'ready',
        options: [
          {
            id: 'model',
            name: 'Model',
            kind: 'model',
            currentValue: models[chat[1]!],
            options: [FREE, PAID].map((value) => ({ value, name: value })),
          },
        ],
      })
    }
    if (chat) {
      return json({
        title: chat[1],
        runtimeId: 'r',
        agentRuntime: models[chat[1]!] ? 'opencode' : 'claude-code',
        messages: [],
        activeRun: null,
      })
    }
    if (pathname === '/mexerica-chrome/links') {
      links.push(await request.text())

      return json({ ok: true })
    }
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

      return new Response('data: {"type":"atlas-turn-complete"}\n\n', {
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

    panelTab = await inExtension<number>(`
      const auth = { token: 'x', serverUrl: '${base}', user: { id: 'u1', email: 'a@example.com' } };
      await chrome.storage.local.set({ 'mexerica.onboarded': true, 'mexerica.auth': auth });
      const { tabs } = await chrome.windows.create({ url: '${base}/panel-page', focused: true });
      return tabs[0].id;`)
    models.panel = PAID
    await openPanel()
  }, 40_000)

  afterAll(() => {
    browser?.kill()
    server?.stop(true)
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })

  const mentionKey = 'mexerica.xMentionPending'
  const mentions = () =>
    inExtension<string[]>(`
      const stored = await chrome.storage.local.get('${mentionKey}');
      return (stored['${mentionKey}'] ?? []).map((m) => m.id);`)
  const shown = () =>
    inExtension<{ banner: string; action?: string; typed: string; choices: string[] }>(
      `const banner = document.getElementById('error-banner');
      return {
        banner: banner.hidden ? '' : banner.textContent,
        action: banner.querySelector('button')?.textContent,
        typed: document.getElementById('composer-input').value,
        choices: [...document.getElementById('sel-model').options].filter((o) => !o.disabled).map((o) => o.value),
      };`,
      panelPage,
    )
  const pressSend = (text: string) =>
    inExtension(
      `document.getElementById('composer-input').value = '${text}';
      document.getElementById('btn-send').click();`,
      panelPage,
    )
  /** The list shows the model refused, although it was changed elsewhere. */
  const chosen = () =>
    inExtension<string>(`return document.getElementById('sel-model').value`, panelPage)
  const chooseFromBanner = async (model: string) => {
    while ((await chosen()) !== FREE) await Bun.sleep(20)

    return inExtension<boolean>(
      `document.querySelector('#error-banner button').click();
      const open = !document.getElementById('prefs-drawer').hidden;
      const select = document.getElementById('sel-model');
      select.value = '${model}';
      select.dispatchEvent(new Event('change'));
      return open;`,
      panelPage,
    )
  }

  test('the panel keeps the message until another model is chosen', async () => {
    chats.length = 0
    models.panel = FREE
    await pressSend('my-question')
    while (!(await shown()).banner) await Bun.sleep(20)
    expect(await shown()).toMatchObject({
      action: expect.stringMatching(/./),
      typed: 'my-question',
      choices: ['', PAID],
    })
    expect(chats).toEqual([])

    expect(await chooseFromBanner(PAID)).toBe(true)
    while (models.panel !== PAID) await Bun.sleep(20)
    expect((await shown()).banner).toBe('')
    await pressSend('my-question')
    while (!chats.length) await Bun.sleep(20)
    expect(chats[0]).toContain('my-question')
  }, 20_000)

  test('a mention on X stays saved, and goes out on the model chosen', async () => {
    await Bun.sleep(300)
    chats.length = 0
    models.panel = FREE
    await inExtension(`await chrome.storage.local.set({ '${mentionKey}': [{ id: 'm1', account: '${server.url.origin} u1', payload: {
      replyText: 'm1', ask: 'ask-m1', pageUrl: 'https://x.com/a/status/1', posts: [], capturedAt: 1,
    } }] })`)
    while (!(await shown()).banner) await Bun.sleep(20)
    await Bun.sleep(300)
    expect(chats).toEqual([])
    expect(await mentions()).toEqual(['m1'])

    await chooseFromBanner(PAID)
    while ((await mentions()).length) await Bun.sleep(20)
    expect(chats).toHaveLength(1)
    expect(chats[0]).toContain('ask-m1')
  }, 20_000)

  test('an Agent of the Desktop reads nothing in Chrome on such a model', async () => {
    models.desktop = FREE
    for (const op of ['look', 'capture', 'list_tabs', 'devtools'] as const) {
      const result = await call('desktop', op)

      expect(result).toEqual({
        ok: false,
        code: 'unsupported',
        error: expect.stringContaining('another model'),
      })
    }
    models.desktop = PAID
    expect(await call('desktop', 'look')).toMatchObject({ ok: true, data: { tabId: panelTab } })
    expect(await call('on-claude-code', 'look')).toMatchObject({ ok: true })
  }, 20_000)

  test('a check that hangs holds the steps of the others for ten seconds at most', async () => {
    const start = Date.now()
    const [stuck, next] = await Promise.all([call('hangs', 'look'), call('on-claude-code', 'look')])

    expect(stuck).toMatchObject({ ok: false, code: 'unsupported' })
    expect(next).toMatchObject({ ok: true })
    expect(Date.now() - start).toBeLessThan(14_000)
  }, 20_000)

  test('the address and title of the page are not told to every Agent', async () => {
    await inExtension(`await chrome.tabs.reload(${panelTab})`)
    await Bun.sleep(600)
    expect(links.length).toBeGreaterThan(0)
    expect(links.some((link) => link.includes(`"tabId":${panelTab}`))).toBe(true)
    expect(links.join()).not.toMatch(/panel-page|Panel page/)
  }, 20_000)

  const NOTICED = 'mexerica.xMentionsNoticed'
  const notice = () =>
    inExtension<{ text: string; on: boolean } | null>(
      `const card = document.querySelector('.mentions-notice');
      return card?.offsetParent ? { text: card.innerText, on: card.querySelector('input').checked } : null;`,
      panelPage,
    )
  const reopen = async (before = '') => {
    await closePanel()
    await inExtension(before)
    await openPanel()
    await Bun.sleep(300)
  }

  test('who updates reads once what mentions keep, and can turn them off there', async () => {
    // A new installation reads it on the welcome screen.
    expect(
      await inExtension(`return (await chrome.storage.local.get('${NOTICED}'))['${NOTICED}']`),
    ).toBe(true)
    expect(await notice()).toBeNull()

    await reopen(`await chrome.storage.local.remove('${NOTICED}')`)
    expect(await notice()).toMatchObject({
      on: true,
      text: expect.stringContaining('@mexericabot'),
    })
    const asksForChrome = () =>
      inExtension<boolean>(`return !document.getElementById('access-slot').hidden`, panelPage)

    // The question about using this Chrome comes after it, so the message box stays in view.
    expect(await asksForChrome()).toBe(false)
    // Nothing waits for an answer.
    chats.length = 0
    await pressSend('with-the-notice-open')
    while (!chats.length) await Bun.sleep(20)
    await inExtension(`document.querySelector('.mentions-notice input').click()`, panelPage)
    await Bun.sleep(200)
    expect(
      await inExtension(
        `return (await chrome.storage.local.get('mexerica.settings'))['mexerica.settings'].xMentionsEnabled`,
      ),
    ).toBe(false)
    await inExtension(`document.querySelector('.mentions-notice button').click()`, panelPage)
    expect(await notice()).toBeNull()
    expect(await asksForChrome()).toBe(true)
    await reopen()
    expect(await notice()).toBeNull()
  }, 30_000)

  test('who turned mentions off before is not told', async () => {
    await reopen(`await chrome.storage.local.remove('${NOTICED}');
      await chrome.storage.local.set({ 'mexerica.settings': { xMentionsEnabled: false } });`)
    expect(await notice()).toBeNull()
  }, 20_000)
})
