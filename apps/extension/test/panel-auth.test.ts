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

type Reply = { id?: number; result?: unknown; error?: { message: string } }
type PanelState = {
  shell: boolean
  signIn: boolean
  notice?: string
  error?: string
  savedSession: boolean
}

describe.skipIf(!chromePath)('the session check when the side panel opens', () => {
  const folder = mkdtempSync(join(tmpdir(), 'mexerica-panel-auth-'))
  const pending = new Map<number, (reply: Reply) => void>()
  let server: ReturnType<typeof Bun.serve>
  let browser: ChildProcess
  let nextId = 0
  let extension = ''
  let blank = ''
  let panel = { targetId: '', sessionId: '' }

  /** What the pretend server does in the running test. */
  let asked: string[] = []
  let teams: { id: string; name: string }[] = []
  let teamsStatus = 200
  let heldPath = ''
  let held = Promise.withResolvers<void>()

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

  const state = () =>
    evaluate<PanelState>(
      panel.sessionId,
      `const saved = await chrome.storage.local.get('mexerica.auth');
      return {
        shell: Boolean(document.querySelector('.panel-shell')),
        signIn: Boolean(document.querySelector('.panel-auth-wrap')),
        notice: document.querySelector('.panel-auth-wrap')?.textContent,
        error: document.getElementById('error-banner')?.textContent,
        savedSession: Boolean(saved['mexerica.auth']),
      };`,
    )

  /** Opens the panel and returns it once it shows the chat or the sign-in screen. */
  const openPanel = async (): Promise<PanelState> => {
    panel = await openTab('panel.html')
    const end = Date.now() + 8000

    while (Date.now() < end) {
      const now = await state().catch(() => null)

      if (now?.shell || now?.signIn) return now
      await Bun.sleep(20)
    }
    throw new Error('the panel never appeared')
  }

  const answer = async (request: Request): Promise<Response> => {
    const { pathname, searchParams } = new URL(request.url)
    const json = (value: unknown, status = 200) => Response.json(value, { status, headers: CORS })

    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS })
    asked.push(pathname)
    if (pathname === heldPath) await held.promise
    if (pathname === '/auth/me') return json({ id: 'u1', email: 'a@example.com' })
    if (pathname === '/teams') {
      return teamsStatus === 200
        ? json({ teams })
        : json({ error: { code: 'x', message: `teams failed ${teamsStatus}` } }, teamsStatus)
    }
    if (pathname === '/agent/conversations') {
      const bots = searchParams.get('bots') ? [{ sessionId: 'A', title: 'Bot A' }] : []

      return json({ conversations: bots })
    }
    if (pathname === '/agent/conversations/A') return json({ messages: [], activeRun: null })
    if (pathname === '/mexerica-chrome/links') return json({ ok: true })
    if (pathname.endsWith('/events')) {
      const stream = new ReadableStream<string>({
        start: (controller) => controller.enqueue('data: {"type":"connected"}\n\n'),
      })

      return new Response(stream.pipeThrough(new TextEncoderStream()), {
        headers: { ...CORS, 'content-type': 'text/event-stream' },
      })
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
    teams = [{ id: 't1', name: 'Team' }]
    teamsStatus = 200
    heldPath = ''
    held = Promise.withResolvers<void>()
    await evaluate(
      blank,
      `const auth = { token: 'x', serverUrl: '${server.url.origin}', user: { id: 'u1', email: 'a@example.com' } };
      await chrome.storage.local.clear();
      await chrome.storage.local.set({ 'mexerica.onboarded': true, 'mexerica.auth': auth });`,
    )
    asked = []
  })

  afterEach(async () => {
    held.resolve()
    await send('Target.closeTarget', { targetId: panel.targetId })
  })

  test('the teams are the first request, and nothing asks for /auth/me', async () => {
    expect(await openPanel()).toMatchObject({ shell: true, error: '', savedSession: true })
    expect(asked[0]).toBe('/teams')
    expect(asked).not.toContain('/auth/me')
  }, 20_000)

  test('a refused session shows the sign-in screen and is forgotten', async () => {
    teamsStatus = 401
    const now = await openPanel()

    expect(now).toMatchObject({ shell: false, signIn: true, savedSession: false })
    expect(now.notice).toContain('Sessão expirada. Entre novamente.')
    expect(asked).toEqual(['/teams'])
  }, 20_000)

  test('a person with no team stays signed in', async () => {
    teams = []
    expect(await openPanel()).toMatchObject({ shell: true, error: '', savedSession: true })
    expect(asked).toEqual(['/teams'])
  }, 20_000)

  test('a server error shows its text and keeps the session', async () => {
    teamsStatus = 500
    expect(await openPanel()).toMatchObject({
      shell: true,
      signIn: false,
      error: 'teams failed 500',
      savedSession: true,
    })
    expect(asked).toEqual(['/teams'])
  }, 20_000)

  test.each(['/teams', '/agent/conversations/A'])(
    'signing out elsewhere while %s loads leaves the sign-in screen',
    async (path) => {
      heldPath = path
      const opened = openPanel()

      while (!asked.includes(path)) await Bun.sleep(10)
      await evaluate(blank, `await chrome.storage.local.remove('mexerica.auth')`)
      expect(await opened).toMatchObject({ shell: false, signIn: true })
      held.resolve()
      // The late answer must not put the chat back over the sign-in screen.
      await Bun.sleep(500)
      expect(await state()).toMatchObject({ shell: false, signIn: true, savedSession: false })
    },
    20_000,
  )
})
