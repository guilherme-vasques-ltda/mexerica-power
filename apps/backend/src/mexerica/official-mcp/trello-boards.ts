import { z } from 'zod'

import { logEvent } from '@/lib/observability'

const MAX_BYTES = 1024 * 1024
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export type BoardsRead = {
  id: string | number
  /** The one workspace asked for, or null when the call lists the person's own boards. */
  workspace: string | null
}

/** What the answer to this call is held to; null when the call has no id to answer. */
export function boardsRead(id: unknown, params: unknown): BoardsRead | null {
  if (typeof id !== 'string' && typeof id !== 'number') return null
  const args = isObject(params) && isObject(params.arguments) ? params.arguments : {}

  if (args.action !== 'list_by_workspace') return { id, workspace: null }
  const asked = typeof args.workspaceId === 'string' ? args.workspaceId : ''

  // Without a workspace id in Trello's own form, no board can match it.
  return { id, workspace: /^ari:cloud:trello::workspace\/([a-f0-9]{24})$/u.exec(asked)?.[1] ?? '' }
}

const cursor = z.string().min(1).max(4096).nullish()
const board = z.object({
  id: z.string().regex(/^ari:cloud:trello::board\/workspace\/[a-f0-9]{24}\/[a-f0-9]{24}$/u),
  name: z.string().max(16_384),
  url: z
    .string()
    .regex(/^https:\/\/trello\.com\/b\/[A-Za-z0-9]{1,64}(?:\/[^\s?#]{0,1024})?$/u)
    .optional(),
  closed: z.boolean().optional(),
})
const boards = z.array(board).max(100)
const relayPage = z.object({
  pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: cursor }),
})
const plainPage = z.object({ hasMore: z.boolean(), nextCursor: cursor })

/**
 * Atlassian publishes the board's fields and the paging, not the name of the list that holds the
 * boards: the answer must have exactly one list, and every item in it must be a board.
 */
function boardsOf(data: unknown, workspace: string | null) {
  if (!isObject(data)) return null
  const lists = Object.values(data).filter(Array.isArray)
  const found = lists.length === 1 ? boards.safeParse(lists[0]) : null

  if (!found?.success) return null
  if (workspace !== null && !found.data.every(({ id }) => id.split('/')[2] === workspace))
    return null
  const relay = relayPage.safeParse(data)
  const plain = plainPage.safeParse(data)

  if (relay.success === plain.success) return null
  const more = relay.success ? relay.data.pageInfo.hasNextPage : plain.data!.hasMore
  const next = (relay.success ? relay.data.pageInfo.endCursor : plain.data!.nextCursor) ?? null

  if (more && next === null) return null

  return {
    boards: found.data,
    pageInfo: { hasNextPage: more, endCursor: more ? next : null },
  }
}

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** The JSON-RPC answer to `id`, from a JSON body or an event stream; anything else is dropped. */
async function answerTo(response: Response, id: string | number) {
  const reader = response.body?.getReader() as ReadableStreamDefaultReader<Uint8Array> | undefined

  if (!reader) return null
  const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
  const events = type === 'text/event-stream'

  if (!events && type !== 'application/json') {
    await reader.cancel().catch(() => {})

    return null
  }
  const answers = (value: unknown) =>
    isObject(value) && value.jsonrpc === '2.0' && value.id === id && !('method' in value)
      ? value
      : null
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let text = ''
  let total = 0

  try {
    for (;;) {
      const { done, value } = await reader.read()

      total += value?.byteLength ?? 0
      if (total > MAX_BYTES) return null
      text += decoder.decode(value, { stream: !done })
      if (events) {
        const blocks = text.split(/\r?\n\r?\n/u)

        text = blocks.pop() ?? ''
        for (const block of blocks) {
          const data = block
            .split(/\r?\n/u)
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).replace(/^ /u, ''))
          const answer = answers(parsed(data.join('\n')))

          if (answer) return answer
        }
      }
      if (done) return events ? null : answers(parsed(text))
    }
  } catch {
    return null
  } finally {
    await reader.cancel().catch(() => {})
  }
}

const reply = (body: object) => Response.json(body, { headers: { 'Cache-Control': 'no-store' } })

/**
 * Trello's list of boards rebuilt with only what identifies each board, its address, whether it is
 * archived, and the paging. Lists, cards, members and anything else in the answer are left out, and
 * an answer in any other form is refused whole.
 */
export async function boardsResponse(response: Response, read: BoardsRead): Promise<Response> {
  const failed = (message: string) =>
    reply({ jsonrpc: '2.0', id: read.id, error: { code: -32002, message } })

  if (!response.ok) {
    await response.body?.cancel().catch(() => {})

    return failed('Trello did not list the boards. Try again shortly.')
  }
  const answer = await answerTo(response, read.id)
  const result = answer?.result

  // Trello's own words may quote content, so the refusal is passed on without them.
  if (answer && ('error' in answer || (isObject(result) && result.isError === true)))
    return failed('Trello refused to list the boards with this account.')
  let data: unknown

  if (isObject(result)) {
    const content = Array.isArray(result.content) ? (result.content as unknown[]) : []
    const only = content.length === 1 && isObject(content[0]) ? content[0] : null

    data =
      result.structuredContent ??
      (only?.type === 'text' && typeof only.text === 'string' ? parsed(only.text) : undefined)
  }
  const list = boardsOf(data, read.workspace)

  if (!list) {
    logEvent('warn', 'official_mcp.trello.unknown_answer', { answered: answer !== null })

    return failed('Trello answered in a form Mexerica does not know, so nothing in it was used.')
  }

  return reply({
    jsonrpc: '2.0',
    id: read.id,
    result: {
      structuredContent: list,
      content: [{ type: 'text', text: JSON.stringify(list) }],
    },
  })
}
