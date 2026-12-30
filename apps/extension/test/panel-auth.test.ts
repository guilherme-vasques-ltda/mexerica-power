import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { spawn } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import type { ChildProcess } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import type { NotesOperation } from '../../../packages/personal-areas/src/notes'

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
  let notesEnabled = false
  const savedNotes = new Map<string, NotesOperation>()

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
  const openPanel = async (file = 'panel.html'): Promise<PanelState> => {
    panel = await openTab(file)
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
    if (notesEnabled && pathname === '/teams/t1/berga/chat') return json({ sessionId: 'A' })
    if (notesEnabled && pathname.startsWith('/teams/t1/personal-notes/v1/')) {
      if (request.headers.get('x-mexerica-expected-user') !== 'u1') return json({}, 404)
      if (pathname.endsWith('/capability')) return json({ personalNotes: true, version: 1 })
      if (pathname.endsWith('/apply')) {
        const op = (await request.json()) as NotesOperation

        if (savedNotes.has(op.id)) return json({ error: { code: 'personal_notes_conflict' } }, 409)
        savedNotes.set(op.id, op)

        return json({ id: op.id, rev: 1 })
      }
      const previous = savedNotes.get(pathname.split('/').at(-1) ?? '')

      return previous && previous.kind === 'note.create' ? json(previous.fields) : json({}, 404)
    }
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
    notesEnabled = false
    savedNotes.clear()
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

  test('an older server keeps the save page control hidden', async () => {
    await openPanel()
    expect(
      await evaluate(panel.sessionId, 'return document.getElementById("btn-save-page").hidden'),
    ).toBe(true)
  }, 20_000)

  test('save the bound page only and prepare a summary without sending or overwriting a draft', async () => {
    notesEnabled = true
    await openPanel('panel.html?tab=1234')
    const result = await evaluate<Record<string, unknown>>(
      panel.sessionId,
      `const clicked = [];
      chrome.tabs.get = async (id) => {
        clicked.push(id);
        return { id, url: 'https://public.example.org/r?lang=pt', title: 'Guia de pesquisa' };
      };
      chrome.tabs.query = async () => [{ id: 1235, url: 'https://other.example.org/' }];
      const btn = document.getElementById('btn-save-page');
      const summary = document.getElementById('btn-summary-draft');
      const input = document.getElementById('composer-input');
      const status = () => document.querySelector('#save-page-feedback [role=status]').textContent;
      const poll = async (ready) => {
        for (let i = 0; i < 100; i++) {
          if (ready()) return;
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        throw new Error('save page state did not settle');
      };
      await poll(() => !btn.hidden);
      btn.click();
      await poll(() => !btn.disabled);
      const once = status();
      btn.click();
      await poll(() => !btn.disabled);
      const twice = status();
      input.value = 'Continuar minha pesquisa';
      summary.click();
      await poll(() => !summary.disabled);
      const previous = input.value;
      input.value = '';
      summary.click();
      await poll(() => input.value.length > 0);
      chrome.tabs.get = async () => { throw new Error('tab closed') };
      btn.click();
      await poll(() => !btn.disabled);
      return { once, twice, previous, draft: input.value, lost: status(), clicked };`,
    )

    expect(result).toMatchObject({
      once: 'Link guardado nas Notas.',
      twice: 'Este link já está nas Notas.',
      previous: 'Continuar minha pesquisa',
      draft: expect.stringContaining('https://public.example.org/r?lang=pt'),
      lost: 'Este endereço não pode ser guardado.',
      clicked: [1234, 1234],
    })
    expect([...savedNotes.values()]).toMatchObject([
      {
        kind: 'note.create',
        fields: {
          category: 'Links',
          title: 'Guia de pesquisa',
          body: 'https://public.example.org/r?lang=pt',
        },
      },
    ])
    expect(asked).not.toContain('/agent/chat')
  }, 20_000)

  test('a late answer from the tab cannot save to the account that signed out', async () => {
    notesEnabled = true
    await openPanel('panel.html?tab=1234')
    await evaluate(
      panel.sessionId,
      `const btn = document.getElementById('btn-save-page');
      for (let i = 0; btn.hidden && i < 100; i++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      if (btn.hidden) throw new Error('Notes was not enabled');
      let releaseTab;
      chrome.tabs.get = () => new Promise((resolve) => { releaseTab = resolve; });
      btn.click();
      if (!btn.disabled) throw new Error('Tab lookup did not start');
      await chrome.storage.local.remove('mexerica.auth');
      for (let i = 0; !document.querySelector('.panel-auth-wrap') && i < 100; i++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      if (!document.querySelector('.panel-auth-wrap')) throw new Error('Sign-out did not finish');
      releaseTab({ url: 'https://public.example.org/', title: 'Pesquisa' });`,
    )

    expect(await state()).toMatchObject({ signIn: true, savedSession: false })
    expect(asked).not.toContain('/teams/t1/personal-notes/v1/apply')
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
