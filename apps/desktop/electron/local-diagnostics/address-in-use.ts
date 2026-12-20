import { stripVTControlCharacters } from 'node:util'

import { parseEndpoint, validPort } from './ports.ts'

export type ConflictEndpoint = { port?: number; address?: string }
const MAX_BUFFER = 4_096

export const CONFLICT_COOLDOWN_MS = 30_000

export function parseAddressConflict(line: string): ConflictEndpoint | null {
  const context = /\b(?:listen|bind)(?:\(\))?[: \t]/gi
  const reason = /^(?:EADDRINUSE\b(?::[ \t]+address already in use\b)?|address already in use\b)/i
  let after: string | undefined

  for (const match of line.matchAll(context)) {
    const detail = line.slice(match.index + match[0].length).trimStart()
    const found = reason.exec(detail)

    if (!found) continue
    after = detail
      .slice(found[0].length)
      .trim()
      .replace(/^:[ \t]+/, '')
    break
  }
  if (after === undefined) return null
  const token = /^(?:on\s+)?([^\s,;'"]+)/i.exec(after)?.[1]
  const endpoint = token && parseEndpoint(token)

  if (endpoint) return { port: endpoint.port, address: endpoint.address }
  const number = /^(?:on\s+)?port\s+(\d+)(?=\s|[.,;]|$)/i.exec(after)

  if (number && validPort(Number(number[1]))) return { port: Number(number[1]) }

  return {}
}

export class AddressInUseDetector {
  private buffer = ''

  push(chunk: string): ConflictEndpoint[] {
    // Keep raw fragments until a complete line so ANSI escapes may span writes.
    const conflicts: ConflictEndpoint[] = []
    let start = 0

    for (const match of chunk.matchAll(/[\r\n]/g)) {
      this.append(chunk, start, match.index)
      const conflict = this.flush()

      if (conflict) conflicts.push(conflict)
      this.buffer = ''
      start = match.index + 1
    }
    this.append(chunk, start, chunk.length)

    return conflicts
  }

  private append(chunk: string, start: number, end: number) {
    this.buffer = (this.buffer + chunk.slice(Math.max(start, end - MAX_BUFFER), end)).slice(
      -MAX_BUFFER,
    )
  }

  flush(): ConflictEndpoint | null {
    const conflict = parseAddressConflict(stripVTControlCharacters(this.buffer))

    if (conflict) this.buffer = ''

    return conflict
  }
}

export class RecentConflicts {
  private readonly previous = new Map<number | undefined, number>()

  accept(port: number | undefined, now: number) {
    for (const [key, time] of this.previous) {
      if (now - time >= CONFLICT_COOLDOWN_MS) this.previous.delete(key)
    }
    if (this.previous.has(port) || this.previous.size >= 128) return false
    this.previous.set(port, now)

    return true
  }
}
