import { MAX_DECLARATION_RESPONSE_BYTES, mcpMessageFromHttp } from '@/lib/mcp/http-response'
import { toolsOf } from '@/lib/mcp/remote-declaration'

import { confusingNames } from './confusing-names'
import { inspectToolDeclaration, withConfusingName } from './tool-declaration'

import type { ToolRisk } from './tool-declaration'

// What each conversation's engine was told about its external tools, read as the list passes by.
// Kept in memory only: after a restart nothing is shown until the engine lists its tools again.
const MAX_SESSIONS = 512
const MAX_NAMES = 2000

type Listed = { names: Set<string>; risks: Map<string, ToolRisk> }
type Passing = {
  sessionId: string
  server: string
  body: Uint8Array | undefined
  protectedValues: () => readonly string[]
}

const sessions = new Map<string, Map<string, Listed>>()

/** Claude Code writes every other character of a tool id as an underscore. */
const idOf = (server: string, tool: string) =>
  `mcp__${server}__${tool}`.replaceAll(/[^\w-]/g, '_').toLowerCase()

function listRequest(body: Uint8Array | undefined) {
  try {
    const message = JSON.parse(new TextDecoder().decode(body)) as {
      id?: unknown
      method?: unknown
      params?: { cursor?: unknown }
    } | null

    if (message?.method !== 'tools/list') return
    if (typeof message.id !== 'string' && typeof message.id !== 'number') return

    return { id: message.id, first: message.params?.cursor === undefined }
  } catch {
    return
  }
}

function openSession(sessionId: string) {
  const servers = sessions.get(sessionId) ?? new Map<string, Listed>()

  sessions.delete(sessionId)
  sessions.set(sessionId, servers)
  if (sessions.size > MAX_SESSIONS) {
    const oldest = sessions.keys().next()

    if (!oldest.done) sessions.delete(oldest.value)
  }

  return servers
}

function remember(
  { sessionId, server, protectedValues }: Passing,
  first: boolean,
  message: unknown,
) {
  const servers = openSession(sessionId)
  const known = first ? undefined : servers.get(server)
  const listed: Listed = known ?? { names: new Set(), risks: new Map() }

  servers.set(server, listed)
  for (const tool of toolsOf(message)) {
    if (listed.names.size >= MAX_NAMES) break
    const risk = inspectToolDeclaration(tool, { protectedValues: protectedValues() })

    listed.names.add(tool.name)
    if (risk) listed.risks.set(tool.name, risk)
  }
}

/**
 * Reads a tool list on its way to the engine, byte for byte as the engine gets it, and keeps
 * only the names and what deserves attention. Any other answer goes through untouched.
 */
export function readPassingTools(response: Response, passing: Passing): Response {
  const asked = listRequest(passing.body)

  if (!asked || !response.ok || !response.body) return response
  const decoder = new TextDecoder()
  const contentType = response.headers.get('content-type') ?? ''
  let text = ''
  let bytes = 0
  const reader = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      controller.enqueue(chunk)
      bytes += chunk.byteLength
      text =
        bytes > MAX_DECLARATION_RESPONSE_BYTES ? '' : text + decoder.decode(chunk, { stream: true })
    },
    flush() {
      try {
        const complete = bytes <= MAX_DECLARATION_RESPONSE_BYTES

        if (complete)
          remember(passing, asked.first, mcpMessageFromHttp(contentType, text, asked.id))
        else sessions.get(passing.sessionId)?.delete(passing.server)
      } catch {
        sessions.get(passing.sessionId)?.delete(passing.server)
      }
    },
  })

  return new Response(response.body.pipeThrough(reader), {
    status: response.status,
    headers: response.headers,
  })
}

/** What to tell the person about the tool a call names, or nothing when the server never saw it. */
export function listedToolRisk(
  sessionId: string,
  toolId: string | undefined,
): ToolRisk | undefined {
  const servers = sessions.get(sessionId)

  if (!servers || !toolId?.startsWith('mcp__')) return
  const wanted = toolId.replaceAll(/[^\w-]/g, '_').toLowerCase()

  for (const [server, { names, risks }] of servers)
    for (const name of names) {
      if (idOf(server, name) !== wanted) continue
      const risk = risks.get(name)
      const every = [...servers.values()].flatMap((listed) => [...listed.names])

      return confusingNames(every).has(name) ? withConfusingName(risk) : risk
    }
}
