import { readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import net from 'node:net'
import path from 'node:path'

import { createCredentialBroker } from './broker.ts'
import { createCredentialStore } from './store.ts'

import type { AddressInfo } from 'node:net'
import type { BrokerOptions } from './broker.ts'
import type { AuditEntry } from './transport.ts'
import type { CredentialInput } from '../../../shared/mexerica/agent-credentials.ts'
import type { KeyStore } from '../../main/mexerica/compatible-connection.ts'

/** A made-up value: every test uses this one and never a real key. */
export const FAKE = 'fake-credential-value-1234567890'
export const SCOPE_A = 'user-a@https://api.exemplo.test'
/** The file of rules the store wrote in a directory. */
export const rulesFile = (dir: string) =>
  path.join(dir, readdirSync(dir).find((name) => name.endsWith('.json')) ?? 'missing.json')
export const ORIGIN = 'https://api.exemplo.com'

export const memoryKeys = (): KeyStore & { items: Map<string, string> } => {
  const items = new Map<string, string>()

  return {
    items,
    get: (account) => Promise.resolve(items.get(account) ?? null),
    set: (account, key) => {
      items.set(account, key)

      return Promise.resolve()
    },
    delete: (account) => Promise.resolve(items.delete(account)),
  }
}

export const input = (extra: Partial<CredentialInput> = {}): CredentialInput => ({
  name: 'BILLING_API',
  origin: ORIGIN,
  methods: ['GET', 'POST'],
  pathPrefix: '/v1',
  delivery: { kind: 'bearer' },
  value: FAKE,
  ...extra,
})

/** A local server standing in for the destination; it answers plainly, or leaks what it received on the /v1/leak* paths. */
export async function destination() {
  const seen: { method?: string; url?: string; headers: Record<string, unknown>; body: string }[] =
    []
  const server = createServer((request, response) => {
    let body = ''

    request.on('data', (chunk: Buffer) => {
      body += chunk.toString()
    })
    request.on('end', () => {
      seen.push({ method: request.method, url: request.url, headers: request.headers, body })
      if (request.url?.startsWith('/v1/redirect')) {
        response.writeHead(302, { location: '/v1/echo' })
        response.end()

        return
      }
      const auth = String(request.headers.authorization ?? request.headers['x-api-key'] ?? '')
      const token = auth.replace(/^Bearer /u, '')
      const url = request.url ?? ''
      const plain = {
        'content-type': 'application/json',
        'set-cookie': 'session=abc',
        'x-internal': 'hidden',
      }

      if (url.startsWith('/v1/leak-header-name')) {
        response.writeHead(200, { ...plain, [`x-${token}`]: '1' })
        response.end('{}')
      } else if (url.startsWith('/v1/ratelimit')) {
        response.writeHead(200, {
          ...plain,
          'x-ratelimit-remaining': '9',
          'x-ratelimit-note': 'free text',
        })
        response.end('{}')
      } else if (url.startsWith('/v1/leak-header')) {
        response.writeHead(200, { ...plain, 'x-request-id': auth })
        response.end('{}')
      } else if (url.startsWith('/v1/leak-hidden-header')) {
        response.writeHead(200, { ...plain, 'x-internal': token })
        response.end('{}')
      } else if (url.startsWith('/v1/leak-b64url')) {
        response.writeHead(200, plain)
        response.end(Buffer.from(token).toString('base64url'))
      } else if (url.startsWith('/v1/leak-b64')) {
        response.writeHead(200, plain)
        response.end(`{"v":"${Buffer.from(token).toString('base64')}"}`)
      } else if (url.startsWith('/v1/leak-hex')) {
        response.writeHead(200, plain)
        response.end(Buffer.from(token).toString('hex'))
      } else if (url.startsWith('/v1/leak')) {
        response.writeHead(200, plain)
        response.end(JSON.stringify({ auth }))
      } else {
        response.writeHead(200, { ...plain, 'x-request-id': 'req-1' })
        response.end(JSON.stringify({ ok: true, body }))
      }
    })
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo

  return { seen, target: `http://127.0.0.1:${String(port)}`, close: () => server.close() }
}

export function setup(extra: Partial<BrokerOptions> = {}, target = 'http://127.0.0.1:1') {
  const keys = memoryKeys()
  const dirs = { path: '' }
  const scope = { current: SCOPE_A as string | null }
  const store = createCredentialStore(
    () => dirs.path,
    keys,
    () => scope.current,
  )
  const audit: AuditEntry[] = []
  const broker = createCredentialBroker({
    store,
    audit: (entry) => {
      audit.push(entry)
    },
    resolveTarget: () => target,
    ...extra,
  })

  return { keys, store, audit, broker, dirs, scope }
}

/** What an agent does: connects to its socket, sends one line, reads one line. */
export function ask(socketPath: string, request: unknown): Promise<unknown> {
  return new Promise((resolve) => {
    const socket = net.connect(socketPath)
    let answer = ''

    socket.on('connect', () => socket.write(`${JSON.stringify(request)}\n`))
    socket.on('data', (chunk) => {
      answer += chunk.toString()
    })
    socket.on('error', () => resolve(null))
    socket.on('close', () => {
      try {
        resolve(JSON.parse(answer))
      } catch {
        resolve(null)
      }
    })
  })
}
