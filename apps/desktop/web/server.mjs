// The page's own server: serves the files, keeps each session's token, and passes `/api` on to
// the backend. The browser holds only an opaque cookie.
//   node server.mjs --backend http://127.0.0.1:1234 --port 19600 --files ../dist-web
import { createHash, randomBytes } from 'node:crypto'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const COOKIE = '__Host-mexerica'
const IDLE_MS = 12 * 60 * 60_000
const ABSOLUTE_MS = 7 * 24 * 60 * 60_000
/** Answers that carry a session token, which stays here. */
const SIGN_IN = new Set([
  '/auth/email/verify-code',
  '/auth/mfa/verify',
  '/auth/password/sign-in',
  '/auth/password/set',
])
/** Open before a sign-in. */
const OPEN = new Set([
  ...SIGN_IN,
  '/auth/email/request-code',
  '/auth/mfa/verify/options',
  '/auth/social/login',
])
const PASS_BACK = ['content-type', 'cache-control', 'etag', 'retry-after', 'content-disposition']
const PASS_ON = [
  'content-type',
  'accept',
  'accept-language',
  'if-none-match',
  'x-atlas-client',
  'x-request-id',
  'x-nuphos-request-id',
]
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
}
const POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ')

export function createWebServer({ backend, origin, files }) {
  const sessions = new Map()
  const key = (id) => createHash('sha256').update(id).digest('hex')
  const cookieOf = (request) =>
    /(?:^|;\s*)__Host-mexerica=([\w-]{43})(?:;|$)/u.exec(request.headers.cookie ?? '')?.[1]
  const setCookie = (value, age) =>
    `${COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${String(age)}`

  function sessionOf(request) {
    const id = cookieOf(request)
    const session = id && sessions.get(key(id))
    const now = Date.now()

    if (!session) return null
    if (now - session.usedAt > IDLE_MS || now - session.startedAt > ABSOLUTE_MS) {
      sessions.delete(key(id))

      return null
    }
    session.usedAt = now

    return { ...session, key: key(id) }
  }

  const refuse = (answer, status, code, message, headers = {}) => {
    answer.writeHead(status, {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      ...headers,
    })
    answer.end(JSON.stringify({ error: { code, message } }))
  }

  /** Why a request is not this page's own; a cross-site form or script fails one of these. */
  function foreign(request) {
    if (request.headers['x-mexerica-web'] !== '1') return true
    const site = request.headers['sec-fetch-site']

    if (site && site !== 'same-origin') return true
    const from = request.headers.origin

    if (from) return from !== origin

    return request.method !== 'GET' && request.method !== 'HEAD'
  }

  async function api(request, answer, url) {
    const route = url.pathname.slice('/api'.length)

    if (request.headers.host !== new URL(origin).host || foreign(request))
      return refuse(answer, 403, 'forbidden_origin', 'This request did not come from Mexerica')
    const session = sessionOf(request)

    if (!session && !OPEN.has(route))
      return refuse(answer, 401, 'unauthorized', 'Sign in to continue')
    const headers = Object.fromEntries(
      PASS_ON.flatMap((name) => (request.headers[name] ? [[name, request.headers[name]]] : [])),
    )

    for (const [name, value] of Object.entries(request.headers))
      if (/^x-(atlas|nuphos|mexerica)-/u.test(name) && name !== 'x-mexerica-web')
        headers[name] = value
    // One more hop for the backend's CLIENT_IP_SOURCE, or everybody shares one address's limits.
    headers['x-forwarded-for'] = [request.headers['x-forwarded-for'], request.socket.remoteAddress]
      .filter(Boolean)
      .join(', ')
    if (session) headers.authorization = `Bearer ${session.token}`
    const gone = new AbortController()

    answer.on('close', () => gone.abort())
    const body = ['GET', 'HEAD'].includes(request.method) ? undefined : Readable.toWeb(request)
    let response

    try {
      response = await fetch(`${backend}${route}${url.search}`, {
        method: request.method,
        headers,
        body,
        duplex: 'half',
        redirect: 'manual',
        signal: gone.signal,
      })
    } catch {
      if (!gone.signal.aborted) refuse(answer, 502, 'backend_unreachable', 'Try again in a moment')

      return
    }
    const back = { 'cache-control': 'no-store' }

    for (const name of PASS_BACK)
      if (response.headers.get(name)) back[name] = response.headers.get(name)
    for (const [name, value] of response.headers) if (/^x-/u.test(name)) back[name] = value

    if (SIGN_IN.has(route) && response.ok) {
      const { token, ...rest } = await response.json()
      const id = randomBytes(32).toString('base64url')

      // A sign-in never keeps the id a page arrived with.
      if (session) sessions.delete(session.key)
      sessions.set(key(id), { token, startedAt: Date.now(), usedAt: Date.now() })
      answer.writeHead(response.status, {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        'set-cookie': setCookie(id, ABSOLUTE_MS / 1000),
      })
      answer.end(JSON.stringify({ ...rest, token: 'web-session' }))

      return
    }
    const ended =
      (request.method === 'DELETE' && route === '/auth/sessions/current') ||
      (response.status === 401 && session && route === '/auth/me')

    if (ended && session) {
      sessions.delete(session.key)
      back['set-cookie'] = setCookie('', 0)
    }
    answer.writeHead(response.status, back)
    if (!response.body) return answer.end()
    Readable.fromWeb(response.body)
      .on('error', () => answer.destroy())
      .pipe(answer)
  }

  function file(answer, url) {
    const root = resolve(files)
    let path = join(root, decodeURIComponent(url.pathname))

    if (!path.startsWith(root + sep) || !existsSync(path) || !statSync(path).isFile())
      path = extname(url.pathname) ? null : join(root, 'web/index.html')
    if (!path) return answer.writeHead(404).end()
    answer.writeHead(200, {
      'content-type': TYPES[extname(path)] ?? 'application/octet-stream',
      'cache-control': url.pathname.startsWith('/assets/')
        ? 'public, max-age=31536000, immutable'
        : 'no-store',
      'content-security-policy': POLICY,
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'strict-transport-security': 'max-age=31536000',
    })
    createReadStream(path).pipe(answer)
  }

  return createServer((request, answer) => {
    const url = new URL(request.url ?? '/', origin)

    if (url.pathname.startsWith('/api/')) {
      api(request, answer, url).catch(() => answer.destroy())
    } else file(answer, url)
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Off unless the person who runs the server asks for it.
  if (process.env.MEXERICA_WEB !== 'true') {
    console.error('The web client is off. Set MEXERICA_WEB=true to start it.')
    process.exit(1)
  }
  const { values } = parseArgs({
    options: {
      backend: { type: 'string' },
      port: { type: 'string', default: '19600' },
      files: { type: 'string', default: fileURLToPath(new URL('../dist-web', import.meta.url)) },
    },
  })
  const origin = `http://localhost:${values.port}`

  createWebServer({ backend: values.backend, origin, files: values.files }).listen(
    Number(values.port),
    '127.0.0.1',
    () => console.log(`Mexerica web: ${origin}`),
  )
}
