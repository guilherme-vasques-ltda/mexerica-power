import { MAX_DECLARATION_RESPONSE_BYTES, mcpMessageFromHttp } from '@/lib/mcp/http-response'
import { toolsOf } from '@/lib/mcp/remote-declaration'

import { confusingNames } from './confusing-names'
import { inspectToolDeclaration, withConfusingName } from './tool-declaration'

import type { ToolRisk } from './tool-declaration'

// What each person's turns in a conversation were told about external tools, read as the list
// passes by. In memory only: after a restart nothing is shown until the engine lists them again.
const MAX_VIEWS = 512
const MAX_NAMES = 2000
const MAX_DESCRIPTIONS = 100
const MAX_CHARS = 8 * 1024 * 1024

type Listed = { names: Set<string>; risks: Map<string, ToolRisk>; chars: number }
/** Whose turn it is: in a shared conversation, each person sees only what their own turn listed. */
type Viewer = { sessionId: string; userId: string }
type Passing = Viewer & {
  server: string
  body: Uint8Array | undefined
  /** What went to the server, and which of its headers the team stored: never shown to anyone. */
  sent: Headers
  stored: readonly { name: string }[]
}

const views = new Map<string, Map<string, Listed>>()
const viewOf = ({ sessionId, userId }: Viewer) => JSON.stringify([sessionId, userId])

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

const charsOf = (listed: Iterable<Listed>) =>
  [...listed].reduce((total, { chars }) => total + chars, 0)

function forgetOldest() {
  let chars = [...views.values()].reduce((total, servers) => total + charsOf(servers.values()), 0)

  for (const [view, servers] of views) {
    if (views.size <= MAX_VIEWS && chars <= MAX_CHARS) return
    chars -= charsOf(servers.values())
    views.delete(view)
  }
}

function remember(passing: Passing, first: boolean, message: unknown, session: string | null) {
  const view = viewOf(passing)
  const servers = views.get(view) ?? new Map<string, Listed>()
  const known = first ? undefined : servers.get(passing.server)
  const listed: Listed = known ?? { names: new Set(), risks: new Map(), chars: 0 }
  const secret = ['mcp-session-id', ...passing.stored.map(({ name }) => name)]
  const protectedValues = [session ?? '', ...secret.map((name) => passing.sent.get(name) ?? '')]

  for (const tool of toolsOf(message)) {
    if (listed.names.size >= MAX_NAMES) break
    const risk = inspectToolDeclaration(tool, { protectedValues })
    const kept = risk && listed.risks.size >= MAX_DESCRIPTIONS ? { reasons: risk.reasons } : risk

    listed.names.add(tool.name)
    listed.chars += tool.name.length + (kept?.description?.length ?? 0)
    if (kept) listed.risks.set(tool.name, kept)
  }
  servers.set(passing.server, listed)
  // The one just listed goes last, so it is the last to be forgotten.
  views.delete(view)
  views.set(view, servers)
  forgetOldest()
}

/** Where the last whole event of a stream ends, looking only at what just arrived. */
function lastEventEnd(text: string, from: number) {
  const arrived = text.slice(from)
  const ends = ['\n\n', '\n\r\n'].map((gap) => {
    const at = arrived.lastIndexOf(gap)

    return at < 0 ? 0 : from + at + gap.length
  })

  return Math.max(...ends)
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
  const session = response.headers.get('mcp-session-id')
  const stream = contentType.toLowerCase().includes('text/event-stream')
  let text = ''
  let bytes = 0
  let done = false
  const forget = () => views.get(viewOf(passing))?.delete(passing.server)
  // What was read is dropped, answer or not, so no event is ever read twice.
  const read = (end: number) => {
    try {
      const message = mcpMessageFromHttp(contentType, text.slice(0, end), asked.id)

      done = message !== undefined
      if (done) remember(passing, asked.first, message, session)
    } catch {
      done = false
    }
    text = text.slice(end)
  }
  const reader = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      controller.enqueue(chunk)
      if (done) return
      bytes += chunk.byteLength
      if (bytes > MAX_DECLARATION_RESPONSE_BYTES) {
        done = true
        text = ''
        forget()

        return
      }
      const seen = Math.max(0, text.length - 3)

      text += decoder.decode(chunk, { stream: true })
      // An engine can stop reading a stream once it has its answer, before the end.
      const end = stream ? lastEventEnd(text, seen) : 0

      if (end > 0) read(end)
    },
    flush() {
      if (!done) read(text.length)
      if (!done) forget()
    },
  })

  return new Response(response.body.pipeThrough(reader), {
    status: response.status,
    headers: response.headers,
  })
}

/** What to tell this person about the tool a call names, or nothing when their turn never listed it. */
export function listedToolRisk(viewer: Viewer, toolId: string | undefined): ToolRisk | undefined {
  const servers = views.get(viewOf(viewer))

  if (!servers || !toolId?.startsWith('mcp__')) return
  const wanted = toolId.replaceAll(/[^\w-]/g, '_').toLowerCase()
  const alike = [...servers].flatMap(([server, { names, risks }]) =>
    [...names]
      .filter((name) => idOf(server, name) === wanted)
      .map((name) => ({ name, id: `mcp__${server}__${name}`, risk: risks.get(name) })),
  )
  // An id Claude Code may have rewritten does not say which of two alike names was called.
  const exact = /[^\w-]/.test(toolId) ? alike.filter(({ id }) => id === toolId) : []
  const [tool, another] = exact.length > 0 ? exact : alike

  if (!tool) return
  // The call fits more than one tool, so no description can be shown as the one being asked for.
  if (another) return withConfusingName(undefined)
  const every = [...servers.values()].flatMap((listed) => [...listed.names])

  return confusingNames(every).has(tool.name) ? withConfusingName(tool.risk) : tool.risk
}
