// A real Redis (Valkey) user held to the same rules as in production, and the server in front of an
// API written by each test.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import Redis from 'ioredis'

import { createWebApp } from './app'
import { createSessions } from './sessions'
import { createStore, REDIS_USER_RULES } from './store'

import type { WebServerConfig } from '@/config/web'

export async function limitedRedisUser(redisUrl: string, name: string) {
  const admin = new Redis(redisUrl)
  const password = `test-${crypto.randomUUID()}`

  await admin.call(
    'ACL',
    'SETUSER',
    name,
    'reset',
    'on',
    `>${password}`,
    ...REDIS_USER_RULES.split(' '),
  )
  const url = new URL(redisUrl)

  url.username = name
  url.password = password

  return {
    admin,
    url: url.toString(),
    async close() {
      await admin.call('ACL', 'DELUSER', name)
      admin.disconnect()
    },
  }
}

/** Every key the server wrote, with its raw value. */
export async function webKeys(admin: Redis) {
  const out: Record<string, string> = {}

  for (const key of await admin.keys('mexerica:web:*'))
    out[key] =
      (await admin.type(key)) === 'hash'
        ? JSON.stringify(await admin.hgetall(key))
        : ((await admin.get(key)) ?? '')

  return out
}

export const SECRET = 'test-only-secret-'.repeat(3)

/** Read as a file: this folder imports nothing of `routes/`. */
const apiRoutes = () =>
  Object.keys(
    JSON.parse(
      readFileSync(join(import.meta.dirname, '../../routes/route-access.json'), 'utf8'),
    ) as Record<string, unknown>,
  )

type Handler = (request: Request) => Response | Promise<Response>

/** The server on a real port, its Redis user, and an API whose answers the test chooses. */
export async function startWeb(
  redisUrl: string,
  name: string,
  settings: Partial<WebServerConfig> = {},
) {
  const user = await limitedRedisUser(redisUrl, name)
  const root = mkdtempSync(join(tmpdir(), 'web-app-'))
  let handler: Handler = (_request) => new Response(null, { status: 204 })
  const api = Bun.serve({ port: 0, idleTimeout: 0, fetch: (request) => handler(request) })
  // Filled in once the port, and so the origin, is known.
  const app: { web?: ReturnType<typeof createWebApp> } = {}
  const server = Bun.serve({ port: 0, fetch: (request, self) => app.web!.fetch(request, self) })
  const origin = `http://localhost:${String(server.port)}`
  const config: WebServerConfig = {
    origin,
    port: server.port!,
    files: root,
    apiUrl: `http://localhost:${String(api.port)}`,
    apiPublicUrl: 'https://api.example.test',
    storageOrigin: 'https://storage.example.test',
    redisUrl: user.url,
    secret: SECRET,
    ipKey: 'test-only-ip-key-'.repeat(3),
    clientIpSource: { kind: 'socket' },
    ...settings,
  }

  mkdirSync(join(root, 'web'))
  writeFileSync(join(root, 'web/index.html'), '<!doctype html>')
  app.web = createWebApp(config, apiRoutes())
  const store = createStore(user.url, SECRET)
  const sessions = createSessions(store, config.apiUrl)

  /** What this page's own script sends. */
  const headers = (cookie?: string, extra: Record<string, string> = {}) => ({
    'x-mexerica-web': '1',
    'sec-fetch-site': 'same-origin',
    origin,
    ...(cookie ? { cookie } : {}),
    ...extra,
  })

  return {
    origin,
    config,
    admin: user.admin,
    headers,
    answer(next: Handler) {
      handler = next
    },
    async signedIn(token: string) {
      return `__Host-mexerica=${await sessions.start(token)}`
    },
    async close() {
      app.web!.close()
      store.close()
      await server.stop(true)
      await api.stop(true)
      const keys = await user.admin.keys('mexerica:web:*')

      if (keys.length) await user.admin.del(...keys)
      await user.close()
      rmSync(root, { recursive: true, force: true })
    },
  }
}

export type Web = Awaited<ReturnType<typeof startWeb>>
