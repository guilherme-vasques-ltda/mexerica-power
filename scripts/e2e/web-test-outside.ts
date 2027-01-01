// Opening, scrolling and hovering a conversation of the web client asks nothing of other sites. A
// made-up site counts what reaches it; the same visit under a policy that takes any https picture
// must count requests, or the zero would prove nothing. Our own files still show.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { createServer } from 'node:https'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { askTask } from './approval-feedback-scenarios.ts'
import { pushed } from './media-viewer-scenarios.ts'
import { until } from './processes.ts'

import type { Stack } from './stack.ts'
import type { Browser, Page } from 'playwright-core'

const MEDIA = resolve(import.meta.dirname, '../../apps/ios/tests/fixtures/media')
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)
/** What the page's markup can ask of another site, put in the page itself. */
const RAW = [
  '<img src="https://raw-img.outside.test/x.png">',
  '<picture><source srcset="https://raw-srcset.outside.test/x.png"><img alt=""></picture>',
  '<div style="width:9px;height:9px;background-image:url(https://raw-css.outside.test/x.png)"></div>',
  '<video src="https://raw-video.outside.test/x.mp4" poster="https://raw-poster.outside.test/x.png" autoplay muted></video>',
  '<audio src="https://raw-audio.outside.test/x.mp3" preload="auto"></audio>',
  '<img src="https://api.mexerica.app/redirect.png">',
  '<img src="/api/web-auth/start?provider=google">',
  `<iframe sandbox="allow-popups" srcdoc='<img src="https://raw-frame.outside.test/x.png">'></iframe>`,
].join('')
const REACHED_BEFORE = [
  'after-redirect',
  'raw-audio',
  'raw-css',
  'raw-frame',
  'raw-img',
  'raw-poster',
  'raw-srcset',
  'raw-video',
]

type Hit = { host: string; cookie?: string; referer?: string }

/** One HTTPS server for the other sites, the API's public address and the storage's. */
export async function startOutside(port: number, storage: () => string) {
  const dir = mkdtempSync(join(tmpdir(), 'web-outside-'))
  const [key, cert] = [join(dir, 'key.pem'), join(dir, 'cert.pem')]

  execFileSync(
    'openssl',
    ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost']
      .concat(['-addext', 'subjectAltName=DNS:localhost'])
      .concat(['-keyout', key, '-out', cert]),
    { stdio: 'ignore' },
  )
  const hits: Hit[] = []
  const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
    const host = (req.headers.host ?? '').split(':')[0]!

    if (host === 'localhost') {
      const upstream = httpRequest(
        storage() + (req.url ?? ''),
        { method: req.method, headers: req.headers },
        (answer) => {
          res.writeHead(answer.statusCode ?? 502, answer.headers)
          answer.pipe(res)
        },
      )

      upstream.on('error', () => res.destroy())
      req.pipe(upstream)

      return
    }
    if (host.endsWith('.outside.test') && req.url !== '/favicon.ico')
      hits.push({
        host: host.replace('.outside.test', ''),
        cookie: req.headers.cookie,
        referer: req.headers.referer,
      })
    if (req.url === '/redirect.png')
      res.writeHead(302, { location: 'https://after-redirect.outside.test/x.png' }).end()
    else res.writeHead(200, { 'content-type': 'image/png' }).end(PIXEL)
  })

  await new Promise<void>((done) => server.listen(port, done))

  return {
    hits,
    origin: `https://localhost:${String(port)}`,
    /** For the browser: every made-up host, and the API's public one, is this server. */
    hosts: `MAP *.outside.test 127.0.0.1:${String(port)}, MAP api.mexerica.app 127.0.0.1:${String(port)}`,
  }
}

export type Outside = Awaited<ReturnType<typeof startOutside>>

type Visit = {
  browser: Browser
  stack: Stack
  origin: string
  outside: Outside
  enter: (page: Page) => Promise<void>
  photo: (name: string) => string
}

async function open({ browser, origin, enter }: Visit, title: string, anyHttps: boolean) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    locale: 'pt-BR',
    colorScheme: 'light',
    ignoreHTTPSErrors: true,
  })
  const page = await context.newPage()

  if (anyHttps)
    await page.route(`${origin}/`, async (route) => {
      const answer = await route.fetch()
      const headers = answer.headers()

      headers['content-security-policy'] = headers['content-security-policy']!.replace(
        /(img|media)-src [^;]*/gu,
        "$1-src 'self' data: blob: https:",
      )
      await route.fulfill({ response: answer, headers })
    })
  await enter(page)
  await page.locator('[data-sidebar-row]').filter({ hasText: title }).first().click()
  await page.getByText('Fim das fotos.').first().waitFor()

  return { context, page }
}

/** Reads the conversation as a person does, without a click. */
async function look(page: Page) {
  const desk = page.locator('.workspace-desk')

  await desk.hover()
  for (const by of [-2000, 2000, -600, 600]) {
    await page.mouse.wheel(0, by)
    await page.waitForTimeout(300)
  }
  for (const text of ['markdown.outside.test', 'foto do bolo']) {
    await page.getByText(text).first().hover()
    await page.waitForTimeout(900)
  }
  await page.evaluate((html) => {
    const box = document.createElement('div')

    box.innerHTML = html
    document.body.append(box)
  }, RAW)
  await page.waitForTimeout(2500)
}

const reached = (outside: Outside) => [...new Set(outside.hits.map((hit) => hit.host))].sort()

export async function outsideImages(visit: Visit) {
  const { outside, stack, photo } = visit
  const sessionId = randomUUID()
  const title = 'Separe as fotos de fora da padaria'

  await askTask(stack, sessionId, title)
  const files = [
    await pushed(
      stack,
      'vitamina.jpg',
      readFileSync(join(MEDIA, 'vitamina.jpg')),
      'image/jpeg',
      sessionId,
    ),
    await pushed(stack, 'clip.mp4', readFileSync(join(MEDIA, 'clip.mp4')), 'video/mp4', sessionId),
  ]

  assert.equal(files.length, 2)
  const before = await open(visit, title, true)

  await look(before.page)
  const control = reached(outside)

  await before.context.close()
  for (const host of REACHED_BEFORE)
    assert.ok(
      control.includes(host),
      `the any-https policy lets ${host} out, saw ${control.join()}`,
    )

  outside.hits.length = 0
  const { context, page } = await open(visit, title, false)

  await look(page)
  assert.deepEqual(reached(outside), [], 'no other site hears of the visit')
  const names = async () => (await context.cookies()).map((cookie) => cookie.name)

  assert.deepEqual(await names(), ['__Host-mexerica'], 'a picture leaves the session as it was')
  await page.getByText('markdown.outside.test').first().scrollIntoViewIfNeeded()
  await page.screenshot({ path: photo('outside-card') })

  const shows = (selector: string) =>
    page.evaluate((selector) => {
      const all = [...document.querySelectorAll<HTMLImageElement>(selector)]

      return all.some((image) => image.naturalWidth > 1)
    }, selector)

  await until('the stored picture to show in the conversation', () =>
    shows(`img[src^="${outside.origin}"]`),
  )
  const api = await page.evaluate(async () => {
    const image = new Image()

    image.src = 'https://api.mexerica.app/avatars/x.png'
    await image.decode()

    return image.naturalWidth
  })

  assert.equal(api, 1, 'a picture of the API shows')
  await page.getByRole('button', { name: 'Reproduzir clip.mp4' }).first().click()
  await until('the stored video to load', () =>
    page.evaluate(() =>
      [...document.querySelectorAll('video')].some(
        (video) => video.videoWidth > 0 && video.readyState >= 2,
      ),
    ),
  )
  await page.screenshot({ path: photo('outside-own-files') })
  await page.keyboard.press('Escape')
  assert.deepEqual(reached(outside), [])

  const opening = context.waitForEvent('page')

  await page.getByText('markdown.outside.test').first().click()
  const tab = await opening

  await tab.waitForLoadState()
  assert.equal(await tab.evaluate(() => window.opener), null, 'the new tab cannot reach this page')
  assert.equal(await tab.evaluate(() => document.referrer), '')
  assert.deepEqual(outside.hits, [{ host: 'markdown', cookie: undefined, referer: undefined }])
  // The button of a provider still takes the browser there.
  await page.evaluate(() => {
    void (
      window as unknown as { api: { authLogin: (provider: string) => Promise<unknown> } }
    ).api.authLogin('google')
  })
  await page.waitForURL('https://api.mexerica.app/auth/social/google/start?**')
  assert.ok((await names()).includes('__Host-mexerica-oauth'))
  await context.close()
  console.log(`web outside images: ok (any-https policy reached ${String(control.length)} sites)`)
}
