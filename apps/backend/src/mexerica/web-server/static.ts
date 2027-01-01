// The built page. Only the files found at start can be served, so no request names a path on disk.
import { readdirSync } from 'node:fs'
import { extname, join, sep } from 'node:path'

import { pageHeaders } from './headers'

import type { PageOrigins } from './headers'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
}

/** The old web app's service worker asks for this; the answer removes it and its caches. */
const SERVICE_WORKER = `self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) await caches.delete(key)
      await self.registration.unregister()
      for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url)
    })(),
  ),
)
`

// Never the main page: passkeys and the mobile apps' link files are not served from here.
const NEVER_THE_PAGE = /^\/(?:passkey|assets|\.well-known)(?:\/|$)/u

type Built = { path: string; br: boolean; gz: boolean }

const takes = (accept: string, coding: string) =>
  accept.split(',').some((part) => {
    const [name, ...params] = part.trim().toLowerCase().split(';')

    return name === coding && !params.some((param) => /^\s*q=0(?:\.0*)?$/u.test(param))
  })

export function pageFiles(root: string, origins: PageOrigins) {
  const common = pageHeaders(origins)
  const notFound = (status: number) =>
    new Response('Not found', { status, headers: { ...common, 'cache-control': 'no-store' } })
  const all = new Set(
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name)),
  )
  const built = new Map<string, Built>()

  for (const path of all) {
    if (/\.(?:br|gz)$/u.test(path)) continue
    built.set(path.slice(root.replace(/\/$/u, '').length).split(sep).join('/'), {
      path,
      br: all.has(`${path}.br`),
      gz: all.has(`${path}.gz`),
    })
  }
  const index = built.get('/web/index.html')

  if (!index) throw new Error(`No built page in ${root}`)

  return (request: Request, pathname: string): Response => {
    const head = request.method === 'HEAD'

    if (request.method !== 'GET' && !head) return notFound(405)
    if (pathname === '/sw.js')
      return new Response(head ? null : SERVICE_WORKER, {
        headers: {
          ...common,
          'content-type': 'text/javascript; charset=utf-8',
          'cache-control': 'no-store',
        },
      })
    const file =
      built.get(pathname) ?? (extname(pathname) || NEVER_THE_PAGE.test(pathname) ? null : index)

    if (!file) return notFound(404)
    const headers = new Headers(common)

    headers.set('content-type', TYPES[extname(file.path)] ?? 'application/octet-stream')
    headers.set('cache-control', cacheOf(pathname, file === index))
    let path = file.path

    if (file.br || file.gz) {
      const accept = request.headers.get('accept-encoding') ?? ''

      headers.set('vary', 'Accept-Encoding')
      if (file.br && takes(accept, 'br')) {
        path += '.br'
        headers.set('content-encoding', 'br')
      } else if (file.gz && takes(accept, 'gzip')) {
        path += '.gz'
        headers.set('content-encoding', 'gzip')
      }
    }

    return new Response(head ? null : Bun.file(path), { headers })
  }
}

function cacheOf(pathname: string, isIndex: boolean): string {
  if (isIndex || pathname.endsWith('.html')) return 'no-store'
  // The build puts a hash of the content in every name under /app/.
  if (pathname.startsWith('/app/')) return 'public, max-age=31536000, immutable'

  return 'public, max-age=3600'
}
