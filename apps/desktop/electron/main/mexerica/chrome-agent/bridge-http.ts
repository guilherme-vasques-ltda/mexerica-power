import type { IncomingMessage, ServerResponse } from 'node:http'

import { EXTENSION_ORIGIN } from './pairing.ts'

export const LOOPBACK = '127.0.0.1'
const MAX_MESSAGE_BYTES = 256 * 1024
const PATHS = new Set(['/v1/pair', '/v1/poll', '/v1/result', '/v1/event', '/v1/disconnect'])

export function requestAllowed(req: IncomingMessage, port: number, paths = PATHS): boolean {
  return (
    req.socket.remoteAddress === LOOPBACK &&
    req.headers.host === `${LOOPBACK}:${String(port)}` &&
    req.headers.origin === EXTENSION_ORIGIN &&
    paths.has(req.url ?? '')
  )
}

export function cors(res: ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', EXTENSION_ORIGIN)
  res.setHeader('Access-Control-Allow-Methods', 'POST')
  res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type')
  res.setHeader('Vary', 'Origin')
}

export function reply(res: ServerResponse, status: number, data?: unknown): void {
  if (res.destroyed || res.writableEnded) return
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.end(data === undefined ? undefined : JSON.stringify(data))
}

export async function body(req: IncomingMessage): Promise<unknown> {
  const size = Number(req.headers['content-length'])

  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_MESSAGE_BYTES)
    throw new Error('Invalid request size')
  const chunks: Buffer[] = []
  let received = 0

  for await (const chunk of req as AsyncIterable<Buffer>) {
    received += chunk.length
    if (received > size) throw new Error('Invalid request size')
    chunks.push(chunk)
  }

  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
}
