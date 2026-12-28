// One tool call to Treg made by this server, with the person's token, which never leaves it.
import { AppError } from '@/lib/errors'

import { readJson } from '../http'
import { accessTokenFor } from '../tokens'

import type { OfficialMcpProvider } from '../provider-types'
import type { OfficialMcpConnection } from '../store'
import type { TokenDeps } from '../tokens'
import type { McpProxyFetch } from '@/lib/mcp/proxy'

const MAX_ANSWER_BYTES = 8 * 1024 * 1024

export type TregAnswer = { data: unknown; isError: boolean }
export type TregCall = (name: string, args: Record<string, unknown>) => Promise<TregAnswer>

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Treg may have received the call: whether it ran, and was charged, is not known. */
export const unknownOutcome = () =>
  new AppError(
    502,
    'treg_outcome_unknown',
    'Treg did not confirm this use: it may have run and been charged. Do not repeat it. Tell the person to check the usage and balance in Treg first.',
  )

function answerOf(body: Record<string, unknown> | null): TregAnswer | null {
  const result = body?.result

  if (!isObject(result)) return null
  if (isObject(result.structuredContent)) {
    return { data: result.structuredContent, isError: result.isError === true }
  }
  const first: unknown = Array.isArray(result.content) ? result.content[0] : undefined

  if (!isObject(first) || typeof first.text !== 'string') return null
  let data: unknown = first.text

  try {
    data = JSON.parse(first.text)
  } catch {
    // Plain text is an answer too.
  }

  return { data, isError: result.isError === true }
}

/** `send` checks, right before the request leaves, that the account may still be used here. */
export function tregClient(input: {
  provider: OfficialMcpProvider
  connection: OfficialMcpConnection
  send: McpProxyFetch
  timeoutMs: number
  deps: TokenDeps
}): TregCall {
  const { provider, connection, send, timeoutMs, deps } = input

  return async (name, args) => {
    const token = await accessTokenFor(connection._id, deps)
    let response: Response

    try {
      response = await send(provider.resource, {
        method: 'POST',
        headers: new Headers({
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2025-06-18',
          authorization: `Bearer ${token}`,
        }),
        body: new TextEncoder().encode(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name, arguments: args },
          }),
        ),
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      if (error instanceof AppError) throw error
      throw unknownOutcome()
    }
    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel().catch(() => {})
      throw new AppError(
        409,
        'official_mcp_reconnect',
        'Treg did not accept this sign-in, so nothing ran. Tell the person to open Connectors, choose Treg and connect the account again.',
      )
    }
    const answer = response.ok
      ? answerOf(await readJson(response, MAX_ANSWER_BYTES).catch(() => null))
      : null

    if (!answer) {
      await response.body?.cancel().catch(() => {})
      throw unknownOutcome()
    }

    return answer
  }
}
