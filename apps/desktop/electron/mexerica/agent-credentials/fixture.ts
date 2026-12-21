import { createServer } from 'node:http'
import net from 'node:net'

import { createCredentialBroker } from './broker.ts'
import { createCredentialStore } from './store.ts'

import type { AddressInfo } from 'node:net'
import type { BrokerOptions } from './broker.ts'
import type { AuditEntry } from './transport.ts'
import type { CredentialInput } from '../../../shared/mexerica/agent-credentials.ts'
import type { KeyStore } from '../../main/mexerica/compatible-connection.ts'

/** A made-up value: every test uses this one and never a real key. */
export const FAKE = 'fake-credential-value-1234567890'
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

/** A local server standing in for the destination; it echoes what it received. */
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

      response.writeHead(200, {
        'content-type': 'application/json',
        'x-request-id': auth,
        'set-cookie': 'session=abc',
        'x-internal': 'hidden-header',
      })
      response.end(
        JSON.stringify({
          auth,
          base64: Buffer.from(auth.replace(/^Bearer /u, '')).toString('base64'),
          body,
        }),
      )
    })
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo

  return { seen, target: `http://127.0.0.1:${String(port)}`, close: () => server.close() }
}

export function setup(extra: Partial<BrokerOptions> = {}, target = 'http://127.0.0.1:1') {
  const keys = memoryKeys()
  const dirs = { path: '' }
  const store = createCredentialStore(() => dirs.path, keys)
  const audit: AuditEntry[] = []
  const broker = createCredentialBroker({
    store,
    audit: (entry) => {
      audit.push(entry)
    },
    resolveTarget: () => target,
    ...extra,
  })

  return { keys, store, audit, broker, dirs }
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
