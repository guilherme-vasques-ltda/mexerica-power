// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import type { Readable } from 'node:stream'

const SSE_BOUNDARY = /\r\n\r\n|\r\n\n|\n\r\n|\n\n|\r\r/u
const EVENT_LIMIT = 4 * 1024 * 1024
const JSON_LIMIT = 32 * 1024 * 1024

export function containsProviderKey(text: string, key: string) {
  const secret = Buffer.from(key)

  for (let depth = 0; depth < 3; depth++) {
    if (text.includes(key)) return true
    for (const [candidate] of text.matchAll(/[A-Za-z0-9+/_-]{4,}={0,2}/gu)) {
      if (
        candidate.length >= Math.ceil((secret.length * 4) / 3) &&
        Buffer.from(candidate, 'base64').includes(secret)
      )
        return true
    }
    const decoded = text
      .replace(/(?:%[\da-f]{2})+/giu, (part) => {
        try {
          return decodeURIComponent(part)
        } catch {
          return part
        }
      })
      .replace(/\\u([\da-f]{4})/giu, (_, hex: string) =>
        String.fromCharCode(Number.parseInt(hex, 16)),
      )
      .replaceAll('\\/', '/')

    if (decoded === text) break
    text = decoded
  }

  return false
}

function validateJson(text: string, key: string) {
  const pending: unknown[] = [JSON.parse(text)]

  while (pending.length > 0) {
    const value = pending.pop()

    if (typeof value === 'string' && containsProviderKey(value, key))
      throw new Error('Unexpected provider response.')
    if (Array.isArray(value)) {
      for (const item of value) pending.push(item)
    } else if (value && typeof value === 'object') {
      for (const [name, child] of Object.entries(value)) pending.push(name, child)
    }
  }
}

function validateEvent(event: string, key: string) {
  if (containsProviderKey(event, key)) throw new Error('Unexpected provider response.')
  const data = event
    .split(/\r\n|\r|\n/u)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).replace(/^ /u, ''))
    .join('\n')

  if (data && data.trim() !== '[DONE]') validateJson(data, key)
}

export async function* checkedProviderResponse(source: Readable, type: string, key: string) {
  const streaming = type === 'text/event-stream'
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let pending = ''

  for await (const chunk of source as AsyncIterable<Uint8Array>) {
    pending += decoder.decode(chunk, { stream: true })
    let match = streaming ? SSE_BOUNDARY.exec(pending) : null

    while (match) {
      const end = match.index + match[0].length

      if (end > EVENT_LIMIT) throw new Error('Unexpected provider response.')
      const event = pending.slice(0, end)

      validateEvent(event, key)
      yield event
      pending = pending.slice(end)
      match = SSE_BOUNDARY.exec(pending)
    }
    if (pending.length > (streaming ? EVENT_LIMIT : JSON_LIMIT))
      throw new Error('Unexpected provider response.')
  }
  pending += decoder.decode()
  if (streaming && !pending) return
  if (streaming) validateEvent(pending, key)
  else validateJson(pending, key)
  yield pending
}
