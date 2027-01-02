import { timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'

import type { IncomingMessage, Server, ServerResponse } from 'node:http'

/* The pieces of IA do Mexerica's loopback relay that hold no sign-in state. */

const TURN_FOLDER = /^[0-9a-f]{32}$/u
const MAX_BODY = 16 * 1024 * 1024

export const sameKey = (given: string, key: string) => {
  const a = Buffer.from(given)
  const b = Buffer.from(key)

  return a.length === b.length && timingSafeEqual(a, b)
}

// eslint-disable-next-line sonarjs/no-hardcoded-ip -- loopback allowlist for the local relay
export const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

/** A server on this computer's loopback, started by the first `listen`; `fail` answers a relay that threw. */
export function loopbackServer(
  relay: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
  fail: (res: ServerResponse) => void,
) {
  let server: Server | undefined
  let port: Promise<number> | undefined

  return {
    listen() {
      port ??= new Promise<number>((resolve, reject) => {
        const started = createServer((req, res) => {
          relay(req, res).catch(() => {
            if (res.headersSent) res.destroy()
            else fail(res)
          })
        })

        started.once('error', (error) => {
          port = undefined
          reject(error)
        })
        started.listen(0, '127.0.0.1', () => {
          server = started
          const address = started.address()

          resolve(typeof address === 'object' && address ? address.port : 0)
        })
      })

      return port
    },
    close() {
      server?.close()
      server?.closeAllConnections()
      server = undefined
      port = undefined
    },
  }
}

export function reply(res: ServerResponse, status: number, code: string, message: string) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify({ error: { message, type: 'mexerica_ai_error', code } }))
}

export async function readBody(req: IncomingMessage): Promise<Buffer | null> {
  const chunks: Buffer[] = []
  let size = 0

  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > MAX_BODY) return null
    chunks.push(chunk as Buffer)
  }

  return Buffer.concat(chunks)
}

/** The file OpenAB writes the turn's permission to spend IA do Mexerica to, every turn. */
export const MEXERICA_AI_TOKEN_FILE = 'MEXERICA_AI_TOKEN'

/**
 * The IA do Mexerica token of the turn whose folder OpenCode names, if it is this runtime's. It
 * names that turn, and the server takes it only while the turn runs; the conversation token
 * beside it is never sent.
 */
export function turnToken(
  folder: string | string[] | undefined,
  credentials: string,
): string | null {
  if (typeof folder !== 'string' || !path.isAbsolute(folder)) return null
  const resolved = path.resolve(folder)

  if (path.dirname(resolved) !== credentials || !TURN_FOLDER.test(path.basename(resolved))) {
    return null
  }
  try {
    return readFileSync(path.join(resolved, MEXERICA_AI_TOKEN_FILE), 'utf8').trim() || null
  } catch {
    return null
  }
}

export const ROUTES = new Map([
  ['GET /v1/models', '/mexerica-ai/v1/models'],
  ['POST /v1/chat/completions', '/mexerica-ai/v1/chat/completions'],
])
