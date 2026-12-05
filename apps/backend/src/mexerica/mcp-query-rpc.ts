import { z } from 'zod'

import { readUniqueMcpMessages } from './connection-policy-mcp'
import { isMcpQueryRead } from './connector-query-tools'

import type { McpQueryProfile } from './connector-query-tools'

const jsonrpc = z.literal('2.0')
const id = z.union([z.string().min(1).max(128), z.number().int().safe()])
const empty = z.strictObject({}).optional()
const request = { jsonrpc, id }

const queryRequest = z.discriminatedUnion('method', [
  z.strictObject({
    ...request,
    method: z.literal('initialize'),
    params: z.strictObject({
      protocolVersion: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
      capabilities: z.object({}),
      clientInfo: z.strictObject({
        name: z.string().min(1).max(100),
        version: z.string().min(1).max(100),
        title: z.string().max(200).optional(),
      }),
    }),
  }),
  z.strictObject({ jsonrpc, method: z.literal('notifications/initialized'), params: empty }),
  z.strictObject({ ...request, method: z.literal('ping'), params: empty }),
  z.strictObject({ ...request, method: z.literal('tools/list'), params: empty }),
  z.strictObject({
    ...request,
    method: z.literal('tools/call'),
    params: z.strictObject({ name: z.string().max(64), arguments: z.unknown() }),
  }),
])

export function parseQueryRpc(profile: McpQueryProfile, body: Uint8Array) {
  const envelope = readUniqueMcpMessages(body)

  if (!envelope?.messages.length || envelope.messages.length > 16) return null
  const { messages, batch } = envelope
  const ids = new Set<z.infer<typeof id>>()
  const checked = []

  for (const message of messages) {
    const parsed = queryRequest.safeParse(message)

    if (!parsed.success) return null
    const row = parsed.data

    if ('id' in row) {
      if (ids.has(row.id)) return null
      ids.add(row.id)
    }
    if (
      row.method === 'tools/call' &&
      !isMcpQueryRead(profile, row.params.name, row.params.arguments)
    )
      return null
    if ((row.method === 'initialize' || row.method === 'tools/list') && messages.length !== 1)
      return null
    checked.push(row)
  }
  const [first] = checked

  if (first?.method === 'tools/list') return { kind: 'list', id: first.id } as const

  return {
    kind: 'forward',
    body: new TextEncoder().encode(JSON.stringify(batch ? checked : first)),
  } as const
}
