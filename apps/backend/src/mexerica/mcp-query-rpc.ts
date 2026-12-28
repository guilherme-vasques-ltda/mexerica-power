import { z } from 'zod'

import { readUniqueMcpMessages } from './connection-policy-mcp'
import { parseMcpQueryArgs } from './connector-query-tools'

import type { McpQueryProfile } from './connector-query-tools'

const jsonrpc = z.literal('2.0')
const id = z.union([z.string().min(1).max(128), z.number().int().safe()])

export type McpQueryId = z.infer<typeof id>
export type McpQueryReply = 'initialize' | 'ping' | 'tools/call'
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
    params: z.strictObject({ name: z.string().max(64), arguments: z.unknown().optional() }),
  }),
])

/** What Claude Code and Codex add to the messages above: a tag per call and a self-description. */
const clientDetails = z
  .object({
    params: z
      .object({
        _meta: z.record(z.string(), z.unknown()).optional(),
        clientInfo: z
          .object({
            description: z.string().max(1000).optional(),
            websiteUrl: z.string().max(1000).optional(),
          })
          .passthrough()
          .optional(),
      })
      .passthrough(),
  })
  .passthrough()

/**
 * Mintlify gets none of those details, which in Codex carry session ids: they are dropped here
 * instead of refusing the client. Any other field, or another format, is still refused.
 */
function withoutClientDetails(profile: McpQueryProfile, message: unknown) {
  if (profile !== 'mintlify_search') return message
  const parsed = clientDetails.safeParse(message)

  if (!parsed.success) return message
  const { _meta, clientInfo, ...params } = parsed.data.params

  if (!clientInfo) return { ...parsed.data, params }
  const { description, websiteUrl, ...client } = clientInfo

  return { ...parsed.data, params: { ...params, clientInfo: client } }
}

export function parseQueryRpc(profile: McpQueryProfile, body: Uint8Array) {
  const envelope = readUniqueMcpMessages(body)

  if (!envelope?.messages.length || envelope.messages.length > 16) return null
  const { messages, batch } = envelope
  const replies = new Map<McpQueryId, McpQueryReply>()
  const checked = []

  for (const message of messages) {
    const parsed = queryRequest.safeParse(withoutClientDetails(profile, message))

    if (!parsed.success) return null
    const row = parsed.data

    if (row.method === 'tools/list') {
      return batch ? null : ({ kind: 'list', id: row.id } as const)
    }
    if ('id' in row) {
      if (replies.has(row.id)) return null
      replies.set(row.id, row.method)
    }
    if (row.method === 'tools/call') {
      const args = parseMcpQueryArgs(profile, row.params.name, row.params.arguments)

      if (!args) return null
      row.params.arguments = args
    }
    if (row.method === 'initialize' && batch) return null
    checked.push(row)
  }
  const [first] = checked

  return {
    kind: 'forward',
    replies,
    batch,
    body: new TextEncoder().encode(JSON.stringify(batch ? checked : first)),
  } as const
}
