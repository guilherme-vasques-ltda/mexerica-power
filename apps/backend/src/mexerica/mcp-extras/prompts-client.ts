import {
  McpListError,
  mcpMessageFromHttp,
  pinnedPost,
  readMcpHttpResponse,
} from '@/lib/mcp/remote-declaration'
import { pinnedFetch } from '@/lib/net/safe-outbound'

import {
  MAX_PROMPT_TEXT,
  cleanPromptText,
  flattenPromptMessages,
  parsePromptsPage,
} from './prompts-flatten'

import type { ExpandedMcpPrompt, McpPromptDescriptor } from './types'
import type { McpHttpResponse, McpPost } from '@/lib/mcp/remote-declaration'

export { MAX_PROMPT_TEXT, flattenPromptMessages }

export const MAX_PROMPT_LIST_PAGES = 10
export const MAX_PROMPTS_PER_SERVER = 100
export const MAX_PROMPT_ARG_CHARS = 2_000
export const PROMPT_CACHE_TTL_MS = 60_000
const MAX_CACHE_ENTRIES = 500
const PROTOCOL = '2025-11-25'
const RESPONSE_BYTE_LIMIT = 512 * 1024

type PromptCacheEntry = {
  updatedAtMs: number
  fetchedAtMs: number
  prompts: McpPromptDescriptor[]
}

const promptCache = new Map<string, PromptCacheEntry>()

export function invalidateMcpPromptsCache(teamId: string, serverId: string): void {
  promptCache.delete(`${teamId}:${serverId}`)
}

export function clearMcpPromptsCacheForTest(): void {
  promptCache.clear()
}

export async function getCachedMcpPrompts(
  teamId: string,
  serverId: string,
  serverUpdatedAtMs: number,
  load: () => Promise<McpPromptDescriptor[]>,
  now = Date.now(),
): Promise<McpPromptDescriptor[]> {
  const key = `${teamId}:${serverId}`
  const existing = promptCache.get(key)

  if (
    existing &&
    existing.updatedAtMs === serverUpdatedAtMs &&
    now - existing.fetchedAtMs < PROMPT_CACHE_TTL_MS
  ) {
    return existing.prompts
  }
  const prompts = await load()

  if (promptCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = promptCache.keys().next().value

    if (oldest !== undefined) promptCache.delete(oldest)
  }
  promptCache.set(key, { updatedAtMs: serverUpdatedAtMs, fetchedAtMs: now, prompts })

  return prompts
}

async function pinnedPostTimeout(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  timeoutMs: number,
): Promise<McpHttpResponse> {
  const response = await pinnedFetch(url, {
    method: 'POST',
    headers: {
      ...headers,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  })

  return await readMcpHttpResponse(response, RESPONSE_BYTE_LIMIT)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readRpcResult(response: McpHttpResponse, expectedId: number): Record<string, unknown> {
  if (response.status < 200 || response.status >= 300) {
    throw new McpListError(`MCP server returned HTTP ${String(response.status)}`)
  }
  let message: unknown

  try {
    message = mcpMessageFromHttp(response.contentType, response.text, expectedId)
  } catch {
    throw new McpListError('MCP server returned invalid JSON')
  }
  if (!isRecord(message) || message.id !== expectedId) {
    throw new McpListError('MCP server returned no matching JSON-RPC response')
  }
  if (isRecord(message.error)) {
    const code = typeof message.error.code === 'number' ? message.error.code : 'error'

    throw new McpListError(`MCP server returned JSON-RPC ${String(code)}`)
  }
  if (!isRecord(message.result)) {
    throw new McpListError('MCP server returned an empty JSON-RPC result')
  }

  return message.result
}

async function openMcpSession(
  url: string,
  headers: { name: string; value: string }[],
  post: McpPost,
): Promise<{ followHeaders: Record<string, string>; initResult: Record<string, unknown> }> {
  const base = Object.fromEntries(headers.map((header) => [header.name, header.value]))
  const opened = await post(url, base, {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: PROTOCOL,
      capabilities: {},
      clientInfo: { name: 'nuphos', version: '0' },
    },
  })
  const initResult = readRpcResult(opened, 1)
  const followHeaders = opened.sessionId ? { ...base, 'mcp-session-id': opened.sessionId } : base

  await post(url, followHeaders, { jsonrpc: '2.0', method: 'notifications/initialized' }).catch(
    () => null,
  )

  return { followHeaders, initResult }
}

export async function listRemoteMcpPrompts(
  server: {
    serverId: string
    serverName: string
    url: string
    headers: { name: string; value: string }[]
  },
  post: McpPost = pinnedPost,
): Promise<McpPromptDescriptor[]> {
  const { followHeaders, initResult } = await openMcpSession(server.url, server.headers, post)
  const caps = isRecord(initResult.capabilities) ? initResult.capabilities : undefined

  if (!caps || !isRecord(caps.prompts)) return []
  const prompts: McpPromptDescriptor[] = []
  const seenCursors = new Set<string>()
  let cursor: string | undefined

  for (let page = 0; page < MAX_PROMPT_LIST_PAGES; page++) {
    const id = page + 2
    const listed = readRpcResult(
      await post(server.url, followHeaders, {
        jsonrpc: '2.0',
        id,
        method: 'prompts/list',
        ...(cursor ? { params: { cursor } } : {}),
      }),
      id,
    )

    for (const item of parsePromptsPage(listed, server.serverId, server.serverName)) {
      prompts.push(item)
      if (prompts.length >= MAX_PROMPTS_PER_SERVER) return prompts
    }
    const next =
      typeof listed.nextCursor === 'string' && listed.nextCursor ? listed.nextCursor : undefined

    if (!next) return prompts
    if (seenCursors.has(next)) throw new McpListError('MCP prompts/list cursor repeated')
    seenCursors.add(next)
    cursor = next
  }

  return prompts
}

export async function getRemoteMcpPrompt(
  server: { url: string; headers: { name: string; value: string }[] },
  name: string,
  rawArgs: Record<string, unknown> = {},
  post: McpPost = (u, h, b) => pinnedPostTimeout(u, h, b, 15_000),
): Promise<ExpandedMcpPrompt> {
  const cleanName = cleanPromptText(name, 128)

  if (!cleanName) throw new McpListError('Invalid prompt name')
  const sanitizedArgs: Record<string, string> = {}

  for (const [key, value] of Object.entries(rawArgs)) {
    if (!key || key.length > 128 || value === undefined) continue
    if (typeof value !== 'string')
      throw new McpListError(`Prompt argument "${key}" must be a string`)
    if (Array.from(value).length > MAX_PROMPT_ARG_CHARS) {
      throw new McpListError(
        `Prompt argument "${key}" exceeds ${String(MAX_PROMPT_ARG_CHARS)} characters`,
      )
    }
    sanitizedArgs[key] = value
  }
  const { followHeaders, initResult } = await openMcpSession(server.url, server.headers, post)
  const caps = isRecord(initResult.capabilities) ? initResult.capabilities : undefined

  if (!caps || !isRecord(caps.prompts)) {
    throw new McpListError('MCP server does not advertise prompts capability')
  }
  const result = readRpcResult(
    await post(server.url, followHeaders, {
      jsonrpc: '2.0',
      id: 2,
      method: 'prompts/get',
      params: {
        name: cleanName,
        ...(Object.keys(sanitizedArgs).length > 0 ? { arguments: sanitizedArgs } : {}),
      },
    }),
    2,
  )
  const flat = flattenPromptMessages(result.messages)
  const description = cleanPromptText(result.description, 500)

  return {
    ...flat,
    ...(description ? { description } : {}),
  }
}
