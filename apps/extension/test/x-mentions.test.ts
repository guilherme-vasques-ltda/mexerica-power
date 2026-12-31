import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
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

/** A made-up thread with the parts of the page the extension reads, and a reply to it. */
const THREAD = `<!doctype html><title>Thread</title>
  <article data-testid="tweet"><div data-testid="User-Name">Ana @ana_exemplo</div>
    <div data-testid="tweetText">Post inventado</div><a href="/ana_exemplo/status/1"><time datetime="2026-01-01">1</time></a></article>
  <form onsubmit="return false"><div data-testid="tweetTextarea_0" contenteditable="true"></div>
    <button type="button" data-testid="tweetButtonInline">Reply</button></form>`

type Message = {
  id?: number
  result?: unknown
  error?: { message: string }
  method?: string
  params?: { requestId?: string }
  sessionId?: string
}
type Saved = { id: string; account?: string; payload: { replyText: string } }

describe.skipIf(!chromePath)('mentions on X', () => {
  const folder = mkdtempSync(join(tmpdir(), 'mexerica-x-mentions-'))
  const pending = new Map<number, (reply: Message) => void>()
  let browser: ChildProcess
  let extension = ''
  let blank = ''
  let post = ''
  let nextId = 0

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

  const openTab = async (url: string) => {
    const { targetId } = await send<{ targetId: string }>('Target.createTarget', { url })
    const { sessionId } = await send<{ sessionId: string }>('Target.attachToTarget', {
      targetId,
      flatten: true,
    })

    return sessionId
  }

  const store = (values: object) =>
    evaluate(blank, `await chrome.storage.local.set(${JSON.stringify(values)})`)
  const saved = () =>
    evaluate<Saved[]>(
      blank,
      `return (await chrome.storage.local.get('mexerica.xMentionPending'))['mexerica.xMentionPending'] ?? []`,
    )
  const signIn = (id: string) =>
    store({
      'mexerica.auth': {
        token: id,
        serverUrl: 'https://server.example',
        user: { id, email: `${id}@example.com` },
      },
    })
  const signOut = () => evaluate(blank, `await chrome.storage.local.remove('mexerica.auth')`)
  const account = (id: string) => `https://server.example ${id}`

  const reply = async (text: string): Promise<Saved[]> => {
    await Bun.sleep(300)
    await evaluate(
      post,
      `document.querySelector('[data-testid=tweetTextarea_0]').innerText = ${JSON.stringify(text)};
      document.querySelector('[data-testid=tweetButtonInline]').click();`,
    )
    await Bun.sleep(300)

    return saved()
  }

  beforeAll(async () => {
    const dist = join(folder, 'dist')

    cpSync(join(extRoot, 'static'), dist, { recursive: true })
    for (const [names, format] of [
      [['background', 'onboarding'], 'esm'],
      [['content/x-mentions-content'], 'iife'],
    ] as const) {
      const build = await Bun.build({
        entrypoints: names.map((name) => join(extRoot, `src/${name}.ts`)),
        outdir: dist,
        naming: '[name].[ext]',
        target: 'browser',
        format,
      })

      expect(build.success).toBe(true)
    }
    const manifest = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'))

    delete manifest.icons
    delete manifest.action.default_icon
    await Bun.write(join(dist, 'manifest.json'), JSON.stringify(manifest))
    await Bun.write(join(dist, 'blank.html'), '<title>Blank</title>')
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
      for (const text of messages) {
        const message = JSON.parse(text) as Message

        // The site is answered here: nothing of this test reaches the real one.
        if (message.method === 'Fetch.requestPaused') {
          void send(
            'Fetch.fulfillRequest',
            {
              requestId: message.params?.requestId,
              responseCode: 200,
              responseHeaders: [{ name: 'content-type', value: 'text/html' }],
              body: Buffer.from(THREAD).toString('base64'),
            },
            message.sessionId,
          )
          continue
        }
        const settle = pending.get(Number(message.id))

        pending.delete(Number(message.id))
        settle?.(message)
      }
    })
    extension = (await send<{ id: string }>('Extensions.loadUnpacked', { path: dist })).id
    blank = await openTab(`chrome-extension://${extension}/blank.html`)
    post = await openTab('about:blank')
    await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, post)
    await send('Page.navigate', { url: 'https://x.com/ana_exemplo/status/1' }, post)
  }, 40_000)

  afterAll(() => {
    browser?.kill()
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })

  beforeEach(async () => {
    await evaluate(blank, `await chrome.storage.local.clear()`)
    await Bun.sleep(200)
  })

  test('nothing is saved while signed out', async () => {
    expect(await reply('@mexericabot resume sem conta')).toEqual([])
  }, 20_000)

  test('a mention is saved for the account signed in, and leaves with it', async () => {
    await signIn('u1')
    const [mention] = await reply('@mexericabot resume da conta um')

    expect(mention).toMatchObject({
      account: account('u1'),
      payload: { replyText: '@mexericabot resume da conta um' },
    })
    await signOut()
    await Bun.sleep(300)
    expect(await saved()).toEqual([])
  }, 20_000)

  test('another account never finds what the first one saved', async () => {
    await signIn('u1')
    expect(await reply('@mexericabot resume antes da troca')).toHaveLength(1)
    await signIn('u2')
    await Bun.sleep(300)
    expect(await saved()).toEqual([])
    expect(await reply('@mexericabot resume depois da troca')).toMatchObject([
      { account: account('u2') },
    ])
  }, 20_000)

  test('what has no known account is deleted', async () => {
    const payload = { replyText: 'x', ask: 'x', pageUrl: 'https://x.com/a/status/1', posts: [] }

    await store({ 'mexerica.xMentionPending': [{ id: 'old', payload }] })
    await signIn('u1')
    await Bun.sleep(300)
    expect(await saved()).toEqual([])
  }, 20_000)

  test('the welcome screen says it is on, and turns it off there', async () => {
    await signIn('u1')
    expect(await reply('@mexericabot resume com a opção ligada')).toHaveLength(1)
    const welcome = await openTab(`chrome-extension://${extension}/onboarding.html`)
    const shown = () =>
      evaluate<{ text: string; on: boolean } | null>(
        welcome,
        `const row = document.querySelector('.ob-mentions');
        return row && { text: row.innerText, on: row.querySelector('input').checked };`,
      )

    while (!(await shown())) await Bun.sleep(50)
    expect(await shown()).toMatchObject({ on: true, text: expect.stringContaining('@mexericabot') })
    await evaluate(welcome, `document.querySelector('.ob-mentions input').click()`)
    expect(await reply('@mexericabot resume com a opção desligada')).toEqual([])
    await evaluate(welcome, `document.querySelector('.ob-mentions input').click()`)
    expect(await reply('@mexericabot resume ligada de novo')).toHaveLength(1)
  }, 30_000)
})
