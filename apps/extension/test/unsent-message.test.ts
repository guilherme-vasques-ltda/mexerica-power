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
type PanelState = { chat?: string; box?: string; files: string[]; shown: number; send?: string }
type Gate = { promise: Promise<void>; resolve: () => void }

describe.skipIf(!chromePath)('a message that never left the side panel', () => {
  const folder = mkdtempSync(join(tmpdir(), 'mexerica-panel-unsent-'))
  const pending = new Map<number, (reply: Reply) => void>()
  let server: ReturnType<typeof Bun.serve>
  let browser: ChildProcess
  let nextId = 0
  let extension = ''
  let blank = ''
  let panel = ''
  let panelTarget = ''

  /** Requests the pretend server holds, by the end of their path. */
  let held: Record<string, Gate> = {}
  let uploading = false
  let failing = ''
  /** What reached the server: the chat and the text of each message. */
  let sent: string[] = []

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
    const answered = await send<{ result: { value: T }; exceptionDetails?: object }>(
      'Runtime.evaluate',
      { expression: `(async () => { ${body} })()`, awaitPromise: true, returnByValue: true },
      page,
    )

    if (answered.exceptionDetails) throw new Error(JSON.stringify(answered.exceptionDetails))

    return answered.result.value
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
      panel,
      `return {
        chat: document.querySelector('.conv-picker-label')?.textContent,
        box: document.getElementById('composer-input')?.value,
        files: [...document.querySelectorAll('.tray-pill--file > span:not(.tray-size)')].map((f) => f.textContent),
        shown: document.querySelectorAll('.msg-bubble').length,
        send: document.getElementById('btn-send')?.title,
      };`,
    )

  const waitFor = async (ready: (now: PanelState) => boolean): Promise<PanelState> => {
    const end = Date.now() + 4000
    let now: PanelState = { files: [], shown: 0 }

    while (Date.now() < end) {
      now = await state().catch(() => now)
      if (ready(now)) break
      await Bun.sleep(20)
    }

    return now
  }

  const hold = (path: string) => (held[path] = Promise.withResolvers<void>())
  const signIn = (user: string) =>
    evaluate(
      blank,
      `const auth = { token: '${user}', serverUrl: '${server.url.origin}', user: { id: '${user}', email: 'a@example.com' } };
      await chrome.storage.local.set({ 'mexerica.onboarded': true, 'mexerica.auth': auth });`,
    )
  const pick = async (chat: string) => {
    await click(chat)
    await waitFor((now) => now.chat === chat)
    await Bun.sleep(80)
  }
  const click = (chat: string) =>
    evaluate(
      panel,
      `[...document.querySelectorAll('.conv-opt')].find((o) => o.textContent.includes('${chat}')).click()`,
    )
  const pickTeam = (team: string) =>
    evaluate(
      panel,
      `const teams = document.getElementById('sel-team');
      teams.value = '${team}';
      teams.dispatchEvent(new Event('change'));`,
    )
  const signInAgain = async (user: string) => {
    await press('btn-logout')
    await waitFor((now) => now.chat === undefined)
    await signIn(user)
    await waitFor((now) => now.chat === 'Bot A')
    await Bun.sleep(100)
  }
  const type = (text: string) =>
    evaluate(panel, `document.getElementById('composer-input').value = '${text}'`)
  const attach = (name: string) =>
    evaluate(
      panel,
      `const data = new DataTransfer();
      data.items.add(new File(['x'], '${name}', { type: 'text/plain' }));
      const input = document.getElementById('file-input');
      input.files = data.files;
      input.dispatchEvent(new Event('change'));
      while (![...document.querySelectorAll('.tray-pill--file')].some((f) => f.textContent.includes('${name}')))
        await new Promise((done) => setTimeout(done, 10));`,
    )
  const press = (id: string) => evaluate(panel, `document.getElementById('${id}').click()`)
  const sendWithFile = async () => {
    await attach('a.txt')
    await type('for A')
    await press('btn-send')
    while (!uploading) await Bun.sleep(10)
  }
  const finishUpload = async () => {
    held['/put']!.resolve()
    await Bun.sleep(300)
  }

  const answer = async (request: Request): Promise<Response> => {
    const { pathname, searchParams, origin } = new URL(request.url)
    const json = (value: unknown, status = 200) => Response.json(value, { status, headers: CORS })
    const events = (body: BodyInit) =>
      new Response(body, { headers: { ...CORS, 'content-type': 'text/event-stream' } })

    if (pathname === '/site') {
      return new Response('<title>Site</title>', { headers: { 'content-type': 'text/html' } })
    }
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS })
    if (pathname === '/put') uploading = true
    const step = Object.keys(held).find((path) => pathname.endsWith(path))

    if (step) await held[step]!.promise
    if (failing && pathname.endsWith(failing)) return json({}, 500)
    if (pathname === '/put') return new Response('', { headers: CORS })
    if (pathname.endsWith('/file-transfers')) {
      return json({
        groupId: 'g',
        files: [{ id: 'f', fileName: 'a.txt', uploadUrl: `${origin}/put` }],
      })
    }
    if (pathname.endsWith('/finalize')) {
      return json({
        groupId: 'g',
        status: 'ready',
        files: [{ fileName: 'a.txt', status: 'ready' }],
      })
    }
    if (pathname.endsWith('/file-transfers/downloads')) return json({ groups: [] })
    if (pathname === '/teams') {
      return json({ teams: ['t1', 't2'].map((id) => ({ id, name: id })) })
    }
    if (pathname === '/agent/conversations') {
      const bots = ['A', 'B'].map((id) => ({ sessionId: id, title: `Bot ${id}` }))

      return json({ conversations: searchParams.get('bots') ? bots : [] })
    }
    if (pathname.endsWith('/agent-runtimes')) return json({ runtimes: [] })
    if (pathname === '/mexerica-chrome/links') return json({ ok: true })
    if (pathname.endsWith('/events')) return events(new ReadableStream())
    if (pathname === '/agent/chat') {
      const { id, messages } = (await request.json()) as {
        id: string
        messages: { parts: { text?: string }[] }[]
      }

      sent.push(`${id}: ${messages[0]?.parts[0]?.text?.split('\n').at(-1)}`)
      return events('data: {"type":"atlas-turn-complete"}\n\n')
    }
    if (/^\/agent\/conversations\/[^/]+$/.test(pathname)) {
      return json({ title: 'x', runtimeId: 'r', messages: [], activeRun: null })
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
        const received = JSON.parse(message) as Reply
        const settle = pending.get(Number(received.id))

        pending.delete(Number(received.id))
        if (typeof settle === 'function') settle(received)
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
    held = {}
    hold('/put')
    uploading = false
    failing = ''
    sent = []
    await evaluate(
      blank,
      `await chrome.storage.local.clear();
      await chrome.storage.local.set({ 'mexerica.settings': { serverUrl: '${server.url.origin}', language: 'en', browserAccess: false } });`,
    )
    await signIn('u1')
    const tab = await openTab('panel.html')

    panel = tab.sessionId
    panelTarget = tab.targetId
    await waitFor((now) => now.chat === 'Bot A' && now.send === 'Send')
    await Bun.sleep(100)
  })

  afterEach(async () => {
    for (const gate of Object.values(held)) gate.resolve()
    await send('Target.closeTarget', { targetId: panelTarget })
  })

  const backInBox = { box: 'for A', files: ['a.txt'], shown: 0, send: 'Send' }

  test('Stop during the upload puts it back at once, and it can be sent again once', async () => {
    await sendWithFile()
    await press('btn-send')
    expect(await waitFor((now) => now.box !== '')).toMatchObject(backInBox)
    await finishUpload()
    expect(await state()).toMatchObject(backInBox)
    expect(sent).toEqual([])
    await press('btn-send')
    await waitFor((now) => now.shown === 1 && now.send === 'Send')
    expect(sent).toEqual(['A: for A'])
  }, 20_000)

  test.each(['/file-transfers', '/finalize'])(
    'Stop cancels the upload at %s',
    async (step) => {
      held = {}
      hold(step)
      await attach('a.txt')
      await type('for A')
      await press('btn-send')
      await Bun.sleep(200)
      await press('btn-send')
      expect(await waitFor((now) => now.box !== '')).toMatchObject(backInBox)
    },
    20_000,
  )

  test('the page in use comes back too, and not for another account', async () => {
    const { targetId } = await send<{ targetId: string }>('Target.createTarget', {
      url: `${server.url.origin}/site`,
    })
    const tab = await evaluate<number>(
      blank,
      `while (true) {
        const tab = (await chrome.tabs.query({ status: 'complete' })).find((t) => t.title === 'Site');
        if (tab) return tab.id;
        await new Promise((done) => setTimeout(done, 20));
      }`,
    )
    const pages = () =>
      evaluate<string[]>(
        panel,
        `return [...document.querySelectorAll('.tray-pill:not(.tray-pill--file) > span')].map((p) => p.textContent);`,
      )

    await send('Target.closeTarget', { targetId: panelTarget })
    const opened = await openTab(`panel.html?tab=${tab}`)

    panel = opened.sessionId
    panelTarget = opened.targetId
    await waitFor((now) => now.chat === 'Bot A' && now.send === 'Send')
    await press('btn-page')
    while ((await pages()).length === 0) await Bun.sleep(20)
    await sendWithFile()
    expect(await pages()).toEqual([])
    await press('btn-send')
    await waitFor((now) => now.box !== '')
    expect(await pages()).toEqual(['Site'])
    await signInAgain('u2')
    expect(await pages()).toEqual([])
    await send('Target.closeTarget', { targetId })
  }, 20_000)

  test('it comes back to a box rebuilt in another language', async () => {
    await sendWithFile()
    await evaluate(
      blank,
      `const { 'mexerica.settings': now } = await chrome.storage.local.get('mexerica.settings');
      await chrome.storage.local.set({ 'mexerica.settings': { ...now, language: 'es' } });`,
    )
    await waitFor((now) => now.send !== 'Stop')
    await press('btn-send')
    expect(await waitFor((now) => now.box !== '')).toMatchObject({
      box: 'for A',
      files: ['a.txt'],
    })
  }, 20_000)

  const doubleClickSend = async () => {
    const [x, y] = await evaluate<[number, number]>(
      panel,
      `const box = document.getElementById('btn-send').getBoundingClientRect();
      return [box.x + box.width / 2, box.y + box.height / 2];`,
    )

    for (const clickCount of [1, 2]) {
      for (const kind of ['mousePressed', 'mouseReleased']) {
        const event = { type: kind, x, y, button: 'left', clickCount }

        await send('Input.dispatchMouseEvent', event, panel)
      }
      await Bun.sleep(80)
    }
  }

  test('a double click on Stop does not send it', async () => {
    await sendWithFile()
    await doubleClickSend()
    await finishUpload()
    expect(await state()).toMatchObject(backInBox)
    expect(sent).toEqual([])
  }, 20_000)

  test('a double click on Send puts it back', async () => {
    await attach('a.txt')
    await type('for A')
    await doubleClickSend()
    expect(await state()).toMatchObject(backInBox)
  }, 20_000)

  test('what was written during the upload stays, after the returned text', async () => {
    await sendWithFile()
    await attach('b.txt')
    await type('and more')
    await press('btn-send')
    expect(await waitFor((now) => now.files.length === 2)).toMatchObject({
      box: 'for A\n\nand more',
      files: ['a.txt', 'b.txt'],
    })
    expect(
      await evaluate(
        panel,
        `return [...document.querySelectorAll('.tray-tag-btn')].map((tag) => tag.textContent);`,
      ),
    ).toEqual(['@arq1', '@arq2'])
  }, 20_000)

  test('an upload that fails keeps what was written during it', async () => {
    failing = '/put'
    await sendWithFile()
    await type('and more')
    await finishUpload()
    expect(await state()).toMatchObject({ box: 'for A\n\nand more', files: ['a.txt'], shown: 0 })
  }, 20_000)

  test('another chat never gets it: it waits for its own chat', async () => {
    await sendWithFile()
    await pick('Bot B')
    await type('for B')
    await finishUpload()
    expect(await state()).toMatchObject({ box: 'for B', files: [] })
    await press('btn-send')
    await waitFor((now) => now.shown === 1 && now.send === 'Send')
    expect(sent).toEqual(['B: for B'])
    await pick('Bot A')
    expect(await state()).toMatchObject(backInBox)
    await press('btn-send')
    await waitFor((now) => now.shown === 1 && now.send === 'Send')
    await pick('Bot B')
    await pick('Bot A')
    expect(await state()).toMatchObject({ box: '', files: [] })
  }, 20_000)

  test('passing by its chat on the way to another one does not take it along', async () => {
    await sendWithFile()
    await pick('Bot B')
    hold('/conversations/A')
    await click('Bot A')
    await pick('Bot B')
    held['/conversations/A']!.resolve()
    await Bun.sleep(200)
    expect(await state()).toMatchObject({ box: '', files: [] })
    await pick('Bot A')
    expect(await state()).toMatchObject(backInBox)
  }, 20_000)

  test('two messages left in the same chat both come back', async () => {
    await sendWithFile()
    await pick('Bot B')
    hold('/conversations/A')
    await click('Bot A')
    await attach('b.txt')
    await type('second')
    await press('btn-send')
    await pick('Bot B')
    held['/conversations/A']!.resolve()
    await pick('Bot A')
    expect(await state()).toMatchObject({ box: 'for A\n\nsecond', files: ['a.txt', 'b.txt'] })
  }, 20_000)

  test('a new chat gets its message back when a new chat is opened again', async () => {
    await press('btn-new')
    await waitFor((now) => now.chat === 'New chat')
    await sendWithFile()
    await pick('Bot B')
    expect(await state()).toMatchObject({ box: '', files: [] })
    await press('btn-new')
    expect(await waitFor((now) => now.box !== '')).toMatchObject(backInBox)
  }, 20_000)

  test('another team never gets it: it waits for its own team', async () => {
    await sendWithFile()
    // The team changes on screen before the panel saves the choice and loads that team.
    await evaluate(
      panel,
      `const save = chrome.storage.local.set.bind(chrome.storage.local);
      chrome.storage.local.set = async (value) => {
        await new Promise((done) => setTimeout(done, 400));
        await save(value);
      };`,
    )
    await pickTeam('t2')
    await finishUpload()
    await Bun.sleep(600)
    expect(await state()).toMatchObject({ box: '', files: [] })
    expect(sent).toEqual([])
    await pickTeam('t1')
    expect(await waitFor((now) => now.box !== '')).toMatchObject(backInBox)
  }, 20_000)

  test('another account never gets a message left in a chat', async () => {
    await sendWithFile()
    await pick('Bot B')
    await signInAgain('u2')
    await pick('Bot B')
    await pick('Bot A')
    expect(await state()).toMatchObject({ box: '', files: [] })
  }, 20_000)

  test('the panel starts empty for another account that signs in during the upload', async () => {
    await sendWithFile()
    await signInAgain('u2')
    expect(await state()).toMatchObject({ box: '', files: [] })
  }, 20_000)

  test('the panel starts empty for another account that signs in after Stop', async () => {
    await sendWithFile()
    await press('btn-send')
    await waitFor((now) => now.box !== '')
    await signInAgain('u2')
    expect(await state()).toMatchObject({ box: '', files: [] })
  }, 20_000)

  test('another account never gets a message that is stopped after it signs in', async () => {
    hold('/links')
    await type('for A')
    await press('btn-send')
    await waitFor((now) => now.shown === 1)
    await signInAgain('u2')
    held['/links']!.resolve()
    await Bun.sleep(300)
    expect(await state()).toMatchObject({ box: '', files: [] })
    expect(sent).toEqual([])
  }, 20_000)

  test.each([
    ['its file uploads', '/put', sendWithFile],
    [
      'it is about to be posted',
      '/links',
      async () => {
        hold('/links')
        await type('for A')
        await press('btn-send')
        await waitFor((now) => now.shown === 1)
      },
    ],
  ])(
    'a session saved over the current one while %s never gets the message',
    async (_, step, start) => {
      await start()
      hold('/teams')
      await signIn('u2')
      await Bun.sleep(300)
      held[step]!.resolve()
      await Bun.sleep(300)
      expect(sent).toEqual([])
      held['/teams']!.resolve()
      await Bun.sleep(300)
      expect(await state()).toMatchObject({ chat: 'Bot A', box: '', files: [], shown: 0 })
      expect(sent).toEqual([])
      await type('mine')
      await press('btn-send')
      await waitFor((now) => now.shown === 1 && now.send === 'Send')
      expect(sent).toEqual(['A: mine'])
    },
    20_000,
  )

  test('nothing is sent from the old screen while another session loads', async () => {
    await type('for A')
    hold('/teams')
    await signIn('u2')
    await Bun.sleep(300)
    await press('btn-send')
    await Bun.sleep(300)
    expect(sent).toEqual([])
    held['/teams']!.resolve()
    await waitFor((now) => now.box === '')
    expect(sent).toEqual([])
  }, 20_000)

  test('text alone comes back too when stopped just before it leaves', async () => {
    hold('/links')
    await type('for A')
    await press('btn-send')
    await waitFor((now) => now.shown === 1)
    await press('btn-send')
    held['/links']!.resolve()
    expect(await waitFor((now) => now.box !== '')).toMatchObject({ box: 'for A', shown: 0 })
    expect(sent).toEqual([])
  }, 20_000)

  test('a message the server refuses comes back', async () => {
    failing = '/agent/chat'
    await type('for A')
    await press('btn-send')
    expect(await waitFor((now) => now.box !== '')).toMatchObject({ box: 'for A', shown: 0 })
  }, 20_000)

  test('a post saved from X never lands in the box', async () => {
    hold('/links')
    await evaluate(
      blank,
      `const payload = { replyText: 'x', ask: 'x', pageUrl: 'https://x.com/a/status/1', posts: [], capturedAt: Date.now() };
      await chrome.storage.local.set({ 'mexerica.xMentionPending': [{ id: 'x', payload }] });`,
    )
    expect(await waitFor((now) => now.shown === 1)).toMatchObject({ shown: 1 })
    await pick('Bot B')
    held['/links']!.resolve()
    await pick('Bot A')
    expect(await state()).toMatchObject({ box: '' })
  }, 20_000)

  test('a message that already left is never given back', async () => {
    hold('/agent/chat')
    await type('for A')
    await press('btn-send')
    await Bun.sleep(200)
    await press('btn-send')
    expect(await waitFor((now) => now.send === 'Send')).toMatchObject({ box: '', shown: 1 })
    held['/agent/chat']!.resolve()
    await pick('Bot B')
    await pick('Bot A')
    expect(await state()).toMatchObject({ box: '' })
    expect(sent).toEqual(['A: for A'])
  }, 20_000)
})
