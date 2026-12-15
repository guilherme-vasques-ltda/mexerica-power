import { toolsOf } from '@/lib/mcp/remote-declaration'

import { ORDINARY_REPLY_LIMIT, readOrdinaryReply } from './ordinary-reply'

import type { McpToolDeclaration } from '@/lib/mcp/declaration-budget'

type Rpc = { jsonrpc: '2.0'; id?: number; method: string; params?: object }
type Send = (message: Rpc, headers: Headers, approve?: () => Promise<boolean>) => Promise<Response>
type Session = { id: string | null; version: string }

const SUPPORTED = new Set(['2025-03-26', '2025-06-18', '2025-11-25'])
const HEADER_VALUE = /^[\x21-\x7e]{1,256}$/u
const CURSOR = /^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]{1,512}$/u
const error = () => new Error('Remote MCP request failed')

function sessionHeaders(session?: Session) {
  const headers = new Headers({
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
  })

  if (session?.id) headers.set('mcp-session-id', session.id)
  if (session) headers.set('mcp-protocol-version', session.version)

  return headers
}

async function listOne(
  request: (method: string, params: object, session: Session) => Promise<Record<string, unknown>>,
  session: Session,
  name: string,
) {
  let cursor: string | undefined
  let selected: McpToolDeclaration | undefined
  let bytes = 0
  const seen = new Set<string>()

  for (let page = 0; page < 20; page++) {
    const result = await request('tools/list', cursor ? { cursor } : {}, session)

    bytes += Buffer.byteLength(JSON.stringify(result))
    if (bytes > ORDINARY_REPLY_LIMIT || !Array.isArray(result.tools)) throw error()
    for (const tool of toolsOf({ result })) {
      if (tool.name.toLowerCase() !== name.toLowerCase()) continue
      if (tool.name !== name || selected) throw error()
      selected = tool
    }
    const next = result.nextCursor

    if (next === undefined) return selected
    if (typeof next !== 'string' || !CURSOR.test(next) || seen.has(next)) throw error()
    seen.add(next)
    cursor = next
  }

  throw error()
}

export function createOrdinaryPeer(send: Send) {
  let nextId = 0
  let opening: Promise<Session> | undefined
  let started = false
  let remoteSession: string | null = null

  async function request(
    method: string,
    params: object,
    session: Session,
    approve?: () => Promise<boolean>,
  ) {
    const id = ++nextId
    const reply = await send(
      { jsonrpc: '2.0', id, method, params },
      sessionHeaders(session),
      approve,
    )
    const receivedSession = reply.headers.get('mcp-session-id')

    if (receivedSession && receivedSession !== session.id) {
      void reply.body?.cancel().catch(() => undefined)
      throw error()
    }

    return readOrdinaryReply(reply, id)
  }

  async function open(): Promise<Session> {
    const id = ++nextId
    const response = await send(
      {
        jsonrpc: '2.0',
        id,
        method: 'initialize',
        params: {
          protocolVersion: '2025-06-18',
          capabilities: {},
          clientInfo: { name: 'mexerica', version: '1' },
        },
      },
      sessionHeaders(),
    )
    const result = await readOrdinaryReply(response, id)
    const remoteId = response.headers.get('mcp-session-id')
    const { protocolVersion } = result

    if (
      typeof protocolVersion !== 'string' ||
      !SUPPORTED.has(protocolVersion) ||
      (remoteId !== null && !HEADER_VALUE.test(remoteId))
    )
      throw error()
    const session = { id: remoteId, version: protocolVersion }

    remoteSession = remoteId
    const initialized = await send(
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      sessionHeaders(session),
    )

    void initialized.body?.cancel().catch(() => undefined)
    if (!initialized.ok) throw error()

    return session
  }

  return {
    protectedValues: () => (remoteSession ? [remoteSession] : []),
    async listTool(name: string) {
      opening ??= open()

      return listOne(request, await opening, name)
    },
    async call(name: string, body: string, approve: () => Promise<boolean>) {
      if (started || !opening) throw error()
      started = true

      return request('tools/call', { name, arguments: JSON.parse(body) }, await opening, approve)
    },
  }
}
