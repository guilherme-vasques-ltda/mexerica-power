import { connect } from 'node:net'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import declared from '@/routes/route-access.json'

import { apiPath, createMatcher, passedBy } from './allowed'
import list from './routes.json'
import { startWeb } from './test-support'

import type { Web } from './test-support'

const isPassed = passedBy(Object.keys(declared))
const TOKEN = `nus_${'Ab0_-'.repeat(9).slice(0, 43)}`
const ROUTE = '/api/agent/conversations'

/** A request written byte for byte, so nothing tidies its path on the way. */
function raw(origin: string, target: string, headers: Record<string, string>) {
  const { port, host } = new URL(origin)

  return new Promise<string>((resolve, reject) => {
    let out = ''
    const socket = connect(Number(port), '127.0.0.1', () => {
      const lines = Object.entries({ host, connection: 'close', ...headers })
      const written = lines.map(([k, v]) => `${k}: ${v}`)

      socket.write([`GET ${target} HTTP/1.1`, ...written, '', ''].join('\r\n'))
    })

    socket.on('data', (chunk) => {
      out += chunk.toString()
      // An upgrade request keeps the connection open after its answer.
      if (headers.upgrade && out.includes('\r\n\r\n')) socket.end()
    })
    socket.on('end', () => resolve(out))
    socket.on('error', reject)
  })
}

/** An API answer sent in the pieces the test pushes. */
function pieces(type = 'text/event-stream') {
  let controller!: ReadableStreamDefaultController<Uint8Array>
  let cancelled!: () => void
  const closed = new Promise<void>((resolve) => {
    cancelled = resolve
  })
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c
    },
    cancel() {
      cancelled()
    },
  })

  return {
    response: new Response(stream, { headers: { 'content-type': type } }),
    send: (text: string) => controller.enqueue(new TextEncoder().encode(text)),
    end: () => controller.close(),
    fail: () => controller.error(new Error('gone')),
    closed,
  }
}

async function readAll(answer: Response) {
  let text = ''

  try {
    for await (const chunk of answer.body!) text += new TextDecoder().decode(chunk)
  } catch {
    return { text, whole: false }
  }

  return { text, whole: true }
}

const REDIS_URL = process.env.TEST_REDIS_URL

describe.skipIf(!REDIS_URL)('what is passed to the API', () => {
  let web: Web
  let cookie: string
  let seen: Request[] = []
  const answers = (next: () => Response | Promise<Response>) =>
    web.answer((request) => {
      seen.push(request.clone() as Request)

      return next()
    })
  const get = (path = ROUTE, extra: Record<string, string> = {}, init: RequestInit = {}) =>
    fetch(web.origin + path, { headers: web.headers(cookie, extra), ...init })

  beforeAll(async () => {
    web = await startWeb(REDIS_URL!, 'web-proxy-test')
    cookie = await web.signedIn(TOKEN)
  })

  afterAll(() => web.close())

  test('adds the session’s token and drops what the browser says about who it is', async () => {
    seen = []
    answers(
      () =>
        new Response('{}', {
          headers: { 'content-type': 'application/json', 'set-cookie': 'api=1', location: '/x' },
        }),
    )
    const answer = await get(ROUTE, {
      authorization: 'Bearer forged',
      'x-forwarded-for': '1.2.3.4',
      'x-forwarded-host': 'evil.example',
      forwarded: 'for=1.2.3.4',
      'x-real-ip': '1.2.3.4',
      'cf-connecting-ip': '1.2.3.4',
      'cf-ipcountry': 'XX',
      'x-atlas-client': 'nuphos-desktop/1',
      'x-mexerica-web-client': 'forged',
      'x-mexerica-legal-consent': '1',
    })
    const sent = seen[0]!.headers

    expect(sent.get('authorization')).toBe(`Bearer ${TOKEN}`)
    for (const name of [
      'cookie',
      'x-forwarded-for',
      'x-forwarded-host',
      'forwarded',
      'x-real-ip',
      'cf-connecting-ip',
      'cf-ipcountry',
      'x-atlas-client',
      'x-mexerica-web',
    ])
      expect(sent.get(name)).toBeNull()
    expect(
      [...sent.keys()].filter((k) => /^(cookie|x-forwarded|forwarded|x-real|cf-|x-atlas)/u.test(k)),
    ).toEqual([])
    // Its own signature, never the browser’s text.
    expect(sent.get('x-mexerica-web-client')).not.toBe('forged')
    expect(sent.get('x-mexerica-legal-consent')).toBe('1')
    expect(answer.headers.get('set-cookie')).toBeNull()
    expect(answer.headers.get('location')).toBeNull()
    expect(answer.headers.get('cache-control')).toBe('no-store')
  })

  test('takes the language and the screen to the API, and no other header of ours', async () => {
    seen = []
    answers(
      () =>
        new Response('{}', {
          headers: { 'x-mexerica-voice-reserve': 'used', 'x-mexerica-new-internal': 'x' },
        }),
    )
    const answer = await get(ROUTE, {
      'x-atlas-locale': 'ur',
      'x-atlas-url': '/teams/1',
      'x-atlas-canvas': '1',
      'x-atlas-workflow-repeat-check': '1',
      'x-atlas-client': 'nuphos-desktop/1',
      'x-atlas-kube-context': 'prod',
      'x-mexerica-new-internal': '1',
      'x-nuphos-anything': '1',
    })
    const sent = seen[0]!.headers

    expect(sent.get('x-atlas-locale')).toBe('ur')
    expect(sent.get('x-atlas-url')).toBe('/teams/1')
    expect(sent.get('x-atlas-canvas')).toBe('1')
    expect(sent.get('x-atlas-workflow-repeat-check')).toBe('1')
    for (const name of [
      'x-atlas-client',
      'x-atlas-kube-context',
      'x-mexerica-new-internal',
      'x-nuphos-anything',
    ])
      expect(sent.get(name)).toBeNull()
    expect(answer.headers.get('x-mexerica-voice-reserve')).toBe('used')
    expect(answer.headers.get('x-mexerica-new-internal')).toBeNull()
  })

  test.each([
    ['no header of its own', { 'x-mexerica-web': '' }],
    ['no word from the browser', { 'sec-fetch-site': '' }],
    ['another subdomain', { 'sec-fetch-site': 'same-site' }],
    ['another origin', { origin: 'https://other.mexerica.app' }],
  ])('refuses a request with %s', async (_name, change) => {
    seen = []
    answers(() => new Response('{}'))
    expect((await get(ROUTE, change)).status).toBe(403)
    expect(seen).toEqual([])
  })

  test('refuses a write without the origin, and a request for another host', async () => {
    const headers: Record<string, string> = web.headers(cookie)

    delete headers.origin
    expect((await fetch(web.origin + ROUTE, { method: 'POST', headers })).status).toBe(403)
    expect(
      await raw(web.origin, ROUTE, { ...web.headers(cookie), host: 'evil.example' }),
    ).toStartWith('HTTP/1.1 403')
  })

  test('passes only listed methods and paths, read one way', async () => {
    seen = []
    answers(() => new Response('{}'))
    for (const path of [
      '/api/auth/cli-tokens',
      '/api/admin/session',
      '/api/nothing',
      '/api/teams/x/mexerica-home/brand-new-route',
      '/api/agent//conversations',
      '/api/agent/conversations/..%2f..%2fauth%2fcli-tokens',
      '/api/agent/conversations/a%5c..%5cb',
    ])
      expect((await get(path)).status).toBe(404)
    for (const path of [
      '/api/agent/conversations/../../auth/cli-tokens',
      '/api/agent/conversations/%2e%2e/%2E%2E/auth/cli-tokens',
      '/api/agent/conversations/.%2e/.%2e/admin/session',
    ])
      expect(await raw(web.origin, path, web.headers(cookie))).toMatch(/^HTTP\/1.1 404/u)
    expect((await get(ROUTE, {}, { method: 'PUT' })).status).toBe(404)
    expect(seen).toEqual([])
  })

  test('refuses an upgrade to a WebSocket', async () => {
    seen = []
    const out = await raw(web.origin, ROUTE, {
      ...web.headers(cookie),
      connection: 'Upgrade',
      upgrade: 'websocket',
    })

    expect(out).toStartWith('HTTP/1.1 400')
    expect(seen).toEqual([])
  })

  test('answers 401 and clears the cookie without a session', async () => {
    seen = []
    const answer = await fetch(web.origin + ROUTE, { headers: web.headers() })

    expect(answer.status).toBe(401)
    expect(answer.headers.get('set-cookie')).toContain('Max-Age=0')
    expect(seen).toEqual([])
  })

  test('passes codes, Retry-After and ETag as they came', async () => {
    answers(() => new Response('{}', { status: 429, headers: { 'retry-after': '7' } }))
    const limited = await get()

    expect(limited.status).toBe(429)
    expect(limited.headers.get('retry-after')).toBe('7')
    seen = []
    answers(() => new Response(null, { status: 304, headers: { etag: '"a"' } }))
    const same = await get(ROUTE, { 'if-none-match': '"a"' })

    expect(same.status).toBe(304)
    expect(same.headers.get('etag')).toBe('"a"')
    expect(seen[0]!.headers.get('if-none-match')).toBe('"a"')
  })

  test('sends a write once, even when the API drops the connection', async () => {
    let calls = 0

    web.answer(() => {
      calls += 1
      const broken = pieces('application/json')

      broken.fail()

      return broken.response
    })
    await fetch(`${web.origin}/api/agent/chat`, {
      method: 'POST',
      headers: web.headers(cookie, { 'content-type': 'application/json' }),
      body: '{}',
    })
      .then(readAll)
      .catch(() => undefined)
    await Bun.sleep(300)
    expect(calls).toBe(1)
  })

  test('passes each piece on as it arrives', async () => {
    const stream = pieces()

    answers(() => stream.response)
    const waiting = get()

    stream.send('data: first\n\n')
    const reader = (await waiting).body!.getReader()

    expect(new TextDecoder().decode((await reader.read()).value)).toBe('data: first\n\n')
    stream.send('data: second\n\n')
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('data: second\n\n')
    stream.end()
    expect((await reader.read()).done).toBe(true)
  })

  test('closes the API’s side when the browser leaves', async () => {
    const stream = pieces()
    const leave = new AbortController()

    answers(() => stream.response)
    const waiting = get(ROUTE, {}, { signal: leave.signal })

    stream.send('data: first\n\n')
    await (await waiting).body!.getReader().read()
    leave.abort()
    await stream.closed
  })

  test('breaks the browser’s side when the API drops, never ending it as whole', async () => {
    const stream = pieces()

    answers(() => stream.response)
    const waiting = get()

    stream.send('data: first\n\n')
    const answer = await waiting

    setTimeout(stream.fail, 100)
    expect((await readAll(answer)).whole).toBe(false)
  })

  test.each([
    ['in one piece', [`{"token":"${TOKEN}"}`]],
    ['cut after the prefix', [`{"token":"nus_`, `${TOKEN.slice(4)}"}`]],
    ['cut inside the prefix', [`data: n`, `${TOKEN.slice(1)}\n\n`]],
    ['cut near its end', [`data: ${TOKEN.slice(0, 30)}`, `${TOKEN.slice(30)}\n\n`]],
    ['cut in three', [`data: nu`, `s_${TOKEN.slice(4, 20)}`, TOKEN.slice(20)]],
  ])('cuts an answer that carries a token %s', async (_name, parts) => {
    const stream = pieces()

    answers(() => stream.response)
    const waiting = get()

    const sending = (async () => {
      for (const part of parts) {
        stream.send(part)
        await Bun.sleep(30)
      }
      stream.end()
    })().catch(() => undefined) // The server may already have hung up.
    const got = await waiting.then(readAll).catch(() => ({ text: '', whole: false }))

    expect(got.whole).toBe(false)
    expect(got.text).not.toContain('nus_')
    expect(got.text).not.toContain(TOKEN.slice(4, 20))
    await sending
  })

  test('lets through words that only look like the start of one', async () => {
    const body = 'the menus_ and bonus_total of nus_ and a column'
    const stream = pieces()

    answers(() => stream.response)
    const waiting = get()

    stream.send(body.slice(0, 20))
    stream.send(body.slice(20))
    stream.end()
    expect(await readAll(await waiting)).toEqual({ text: body, whole: true })
  })

  test('drops a header that carries a token', async () => {
    answers(() => new Response('{}', { headers: { 'x-mexerica-debug': TOKEN, etag: TOKEN } }))
    const answer = await get()

    expect([...answer.headers.values()].join()).not.toContain(TOKEN)
  })

  test('never hands HTML or SVG over to open as a page of this address', async () => {
    for (const type of ['text/html', 'image/svg+xml', 'application/xhtml+xml']) {
      answers(() => new Response('<script>1</script>', { headers: { 'content-type': type } }))
      const answer = await get()

      expect(answer.headers.get('content-disposition')).toBe('attachment')
      expect(answer.headers.get('content-security-policy')).toContain('sandbox')
      expect(answer.headers.get('x-content-type-options')).toBe('nosniff')
    }
  })

  test('forgets the session only when the API itself refuses the token', async () => {
    const own = await web.signedIn(TOKEN)
    const headers = web.headers(own)

    web.answer((request) =>
      new URL(request.url).pathname === '/auth/me'
        ? new Response('{}')
        : new Response('{}', { status: 401 }),
    )
    expect((await fetch(web.origin + ROUTE, { headers })).status).toBe(401)
    web.answer(() => new Response('{}'))
    expect((await fetch(web.origin + ROUTE, { headers })).status).toBe(200)
    web.answer(() => new Response('{}', { status: 401 }))
    expect((await fetch(web.origin + ROUTE, { headers })).headers.get('set-cookie')).toContain(
      'Max-Age=0',
    )
    web.answer(() => new Response('{}'))
    expect((await fetch(web.origin + ROUTE, { headers })).status).toBe(401)
  })

  test('signs out here with the API down', async () => {
    const own = await web.signedIn(TOKEN)

    web.answer(() => new Response('down', { status: 503 }))
    const out = await fetch(`${web.origin}/api/auth/sessions/current`, {
      method: 'DELETE',
      headers: web.headers(own),
    })

    expect(out.status).toBe(204)
    expect(out.headers.get('set-cookie')).toContain('Max-Age=0')
    web.answer(() => new Response('{}'))
    expect((await fetch(web.origin + ROUTE, { headers: web.headers(own) })).status).toBe(401)
  })

  test('asks to try again with Redis refusing', async () => {
    await web.admin.call('ACL', 'SETUSER', 'web-proxy-test', '-get')
    try {
      const answer = await get()

      expect(answer.status).toBe(503)
      expect(answer.headers.get('retry-after')).toBe('5')
    } finally {
      await web.admin.call('ACL', 'SETUSER', 'web-proxy-test', '+get')
    }
  })
})

describe('the closed list', () => {
  const all = [
    'GET /teams/:teamId/things/:id',
    'GET /teams/:teamId/things/all-secrets',
    'GET /teams/:teamId/things',
    'POST /files/*',
  ]
  const passes = createMatcher(['GET /teams/:teamId/things/:id', 'POST /files/*'], all)

  test('does not pass a route of the API that is not on it, even where a value would fit', () => {
    expect(passes('GET', '/teams/1/things/2')).toBe(true)
    expect(passes('GET', '/teams/1/things/all-secrets')).toBe(false)
    expect(passes('GET', '/teams/1/things')).toBe(false)
    expect(passes('POST', '/files/a/b')).toBe(true)
    expect(passes('DELETE', '/teams/1/things/2')).toBe(false)
    expect(passes('GET', '/teams/1/things/')).toBe(false)
  })

  test('a route of the API that is not listed wins over a listed one that takes a value there', () => {
    const byListAlone = passedBy([])
    const shadowed = Object.keys(declared)
      .filter((key) => !list.passed.includes(key))
      .map((key) => key.split(' ') as [string, string])
      .filter(([method, path]) => byListAlone(method, path))

    expect(shadowed.length).toBeGreaterThan(0)
    expect(shadowed.filter(([method, path]) => isPassed(method, path))).toEqual([])
  })

  test('reads a path one way: a plain letter written as %xx is no path', () => {
    for (const path of [
      '/agent-journal/%65xport',
      '/agent/triggers/%68istory',
      '/agent/triggers/scheduler-%73tatus',
      '/teams/1/github-installations/session-%74railer',
      '/agent/triggers/%48istory',
      '/agent/triggers/scheduler%2Dstatus',
      '/agent/triggers/%31',
    ])
      expect(apiPath(`/api${path}`)).toBeNull()
    for (const text of ['a b', 'ação', 'x@example.com', 'a:b', '(1)', "it's", 'A-z_0~9', '日本'])
      expect(apiPath(`/api/teams/${encodeURIComponent(text)}`)).toBe(
        `/teams/${encodeURIComponent(text)}`,
      )
  })

  test('the real list keeps credentials and the operator’s area out', () => {
    expect(isPassed('GET', '/agent/conversations')).toBe(true)
    expect(isPassed('POST', '/auth/cli-tokens')).toBe(false)
    expect(isPassed('POST', '/agent/mexerica-device-apps/installations')).toBe(false)
    expect(isPassed('GET', '/agent/mexerica-device-apps/installations/1/next')).toBe(false)
    expect(isPassed('POST', '/agent/mexerica-device-apps/installations/1/results/2')).toBe(false)
    expect(isPassed('POST', '/agent/devices/join-tokens')).toBe(false)
    expect(isPassed('POST', '/auth/native/session/redeem')).toBe(false)
    expect(isPassed('GET', '/teams/1/mexerica-home/brand-new-route')).toBe(false)
  })
})
