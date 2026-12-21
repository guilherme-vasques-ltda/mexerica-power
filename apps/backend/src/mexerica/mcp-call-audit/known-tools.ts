import { readUniqueMcpMessages } from '@/mexerica/connection-policy-mcp'

export const UNKNOWN_TOOL = 'unknown'

const NAME = /^[\p{L}\p{N}_.:-]{1,96}$/u
const MAX_SERVERS = 256
const MAX_TOOLS = 2000
const MAX_LISTING_BYTES = 4 * 1024 * 1024
const known = new Map<string, Set<string>>()

export function eventData(event: string): string {
  return event
    .split(/\r?\n/u)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).replace(/^ /u, ''))
    .join('\n')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The id of the single `tools/list` request a body carries. */
export function parseToolsList(body: Uint8Array | undefined): string | number | undefined {
  const parsed = body && readUniqueMcpMessages(body)

  if (!parsed || parsed.batch) return
  const message = parsed.messages[0]

  if (!isRecord(message) || message.method !== 'tools/list') return
  const id = message.id

  if (typeof id === 'string' || (typeof id === 'number' && Number.isSafeInteger(id))) return id
}

export function learnTools(serverId: string, names: readonly unknown[]) {
  const set = known.get(serverId) ?? new Set<string>()

  known.delete(serverId)
  for (const name of names)
    if (typeof name === 'string' && NAME.test(name) && set.size < MAX_TOOLS) set.add(name)
  known.set(serverId, set)
  if (known.size > MAX_SERVERS) {
    const oldest = known.keys().next()

    if (!oldest.done) known.delete(oldest.value)
  }
}

/** The tool's own name when this server listed it; a fixed marker for any other name. */
export function knownToolName(serverId: string, name: string) {
  return known.get(serverId)?.has(name) ? name : UNKNOWN_TOOL
}

export function forgetKnownTools() {
  known.clear()
}

export function readToolNames(text: string, id: string | number, stream: boolean): string[] {
  const payloads = stream ? text.split(/\r?\n\r?\n/u).map(eventData) : [text]

  for (const payload of payloads) {
    if (!payload) continue
    try {
      const message: unknown = JSON.parse(payload)

      if (isRecord(message) && message.id === id && isRecord(message.result)) {
        const tools = message.result.tools

        return Array.isArray(tools)
          ? tools.flatMap((tool) => (isRecord(tool) ? [tool.name] : [])).filter(isString)
          : []
      }
    } catch {
      continue
    }
  }

  return []
}

const isString = (value: unknown): value is string => typeof value === 'string'

/** Learns the names a server lists, from a copy of its reply; the reply itself is untouched. */
export function watchListing<T extends { ok: boolean; body: unknown; clone(): unknown }>(
  serverId: string,
  body: Uint8Array | undefined,
  response: T,
): T {
  const id = parseToolsList(body)

  if (id !== undefined && response.ok && response.body)
    void learnFrom(serverId, id, response.clone() as Response)

  return response
}

export async function learnFrom(serverId: string, id: string | number, copy: Response) {
  try {
    const stream = copy.headers.get('Content-Type')?.toLowerCase().includes('text/event-stream')
    const reader = copy.body!.getReader() as ReadableStreamDefaultReader<Uint8Array>
    const parts: Uint8Array[] = []
    let size = 0

    for (let read = await reader.read(); !read.done; read = await reader.read()) {
      size += read.value.byteLength
      if (size > MAX_LISTING_BYTES) {
        await reader.cancel()

        return
      }
      parts.push(read.value)
    }
    const text = new TextDecoder().decode(await new Blob(parts).arrayBuffer())

    learnTools(serverId, readToolNames(text, id, stream === true))
  } catch {
    return
  }
}
