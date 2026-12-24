import { describe, expect, test } from 'bun:test'

import { checkBody } from './policy'
import { OFFICIAL_MCP_PROVIDERS } from './providers'
import { boardsResponse } from './trello-boards'

const NORTH = 'a'.repeat(24)
const SOUTH = 'b'.repeat(24)
const ari = (workspace: string, n: number) =>
  `ari:cloud:trello::board/workspace/${workspace}/${String(n).padStart(24, '0')}`
const plan = {
  id: ari(NORTH, 1),
  name: 'Launch',
  url: 'https://trello.com/b/AbCd1234/launch',
  closed: false,
}
const paint = { id: ari(SOUTH, 2), name: 'Paint' }
const pageInfo = { hasNextPage: false, endCursor: null }

const message = (result: unknown, id: unknown = 7) => ({ jsonrpc: '2.0', id, result })
const structured = (structuredContent: unknown) => Response.json(message({ structuredContent }))
const read = async (response: Response, workspace: string | null = null) =>
  (await (await boardsResponse(response, { id: 7, workspace })).json()) as {
    id: number
    result?: { structuredContent: unknown; content: { text: string }[] }
    error?: { code: number; message: string }
  }
const listOf = async (response: Response, workspace: string | null = null) =>
  (await read(response, workspace)).result?.structuredContent

describe('Trello boards answer', () => {
  test('keeps the board and the paging, and nothing nested or unknown', async () => {
    const answer = await read(
      structured({
        boards: [
          {
            ...plan,
            objectId: 'secret',
            desc: 'secret',
            lists: [{ name: 'secret', cards: [{ name: 'secret' }] }],
            listsHasMore: true,
            members: [{ fullName: 'secret' }],
          },
          paint,
        ],
        viewer: { email: 'secret' },
        pageInfo: { hasNextPage: true, endCursor: 'next', total: 'secret' },
      }),
    )
    const list = { boards: [plan, paint], pageInfo: { hasNextPage: true, endCursor: 'next' } }

    expect(answer).toEqual({
      jsonrpc: '2.0',
      id: 7,
      result: {
        structuredContent: list,
        content: [{ type: 'text', text: JSON.stringify(list) }],
      },
    } as never)
    expect(JSON.stringify(answer)).not.toContain('secret')
  })

  test('reads the text form, the other paging Trello documents, and an empty page', async () => {
    const text = JSON.stringify({ items: [plan], hasMore: true, nextCursor: 'c2' })

    expect(await listOf(Response.json(message({ content: [{ type: 'text', text }] })))).toEqual({
      boards: [plan],
      pageInfo: { hasNextPage: true, endCursor: 'c2' },
    })
    expect(await listOf(structured({ boards: [], pageInfo }))).toEqual({ boards: [], pageInfo })
  })

  test('reads an event stream left open, dropping every other message', async () => {
    let cancelled = false
    const events = [
      { jsonrpc: '2.0', method: 'notifications/message', params: { data: 'secret' } },
      message({ structuredContent: { boards: [paint], pageInfo } }, 6),
      message({ structuredContent: { boards: [plan], pageInfo } }),
    ].map((event) => `event: message\r\ndata: ${JSON.stringify(event)}\r\n\r\n`)
    const bytes = new TextEncoder().encode(events.join(''))
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let at = 0; at < bytes.length; at += 50) controller.enqueue(bytes.slice(at, at + 50))
      },
      cancel() {
        cancelled = true
      },
    })
    const response = new Response(stream, { headers: { 'content-type': 'text/event-stream' } })

    expect(await listOf(response)).toEqual({ boards: [plan], pageInfo })
    expect(cancelled).toBe(true)
  })

  test('refuses whole any form it does not know', async () => {
    for (const data of [
      undefined,
      'secret',
      [plan],
      { boards: [plan] },
      { boards: { nodes: [plan] }, pageInfo },
      { boards: [plan], cards: [], pageInfo },
      { boards: [plan, { id: 'secret', name: 'secret' }], pageInfo },
      { boards: [{ ...plan, id: plan.id.replace('board', 'card') }], pageInfo },
      { boards: [{ id: plan.id }], pageInfo },
      { boards: [{ ...plan, url: 'https://evil.example/b/secret' }], pageInfo },
      { boards: [plan], pageInfo: { hasNextPage: true, endCursor: null } },
      { boards: [plan], pageInfo, hasMore: false },
      { boards: Array.from({ length: 101 }, () => plan), pageInfo },
    ]) {
      const answer = await read(structured(data))

      expect(answer).toMatchObject({ id: 7, error: { code: -32002 } })
      expect(JSON.stringify(answer)).not.toContain('secret')
    }
  })

  test('refuses another request, another type, an oversized body and a broken one', async () => {
    const good = { structuredContent: { boards: [plan], pageInfo } }
    const json = { headers: { 'content-type': 'application/json' } }

    for (const response of [
      Response.json(message(good, 8)),
      Response.json([message(good)]),
      new Response(JSON.stringify(message(good)), { headers: { 'content-type': 'text/html' } }),
      new Response('{', json),
      new Response(null, json),
      new Response(JSON.stringify(message({ ...good, padding: 'x'.repeat(1024 * 1024) })), json),
    ])
      expect(await read(response)).toMatchObject({ error: { code: -32002 } })
  })

  test("passes on a refusal without Trello's words", async () => {
    for (const response of [
      Response.json(message({ isError: true, content: [{ type: 'text', text: 'secret' }] })),
      Response.json({ jsonrpc: '2.0', id: 7, error: { code: 1, message: 'secret' } }),
      new Response('secret', { status: 503 }),
    ]) {
      const answer = await read(response)

      expect(answer).toMatchObject({ id: 7, error: { code: -32002 } })
      expect(JSON.stringify(answer)).not.toContain('secret')
    }
  })

  test('one workspace asked for never brings a board of another', async () => {
    const both = () => structured({ boards: [plan, paint], pageInfo })

    expect(await listOf(both())).toEqual({ boards: [plan, paint], pageInfo })
    expect(await listOf(both(), NORTH)).toBeUndefined()
    expect(await listOf(structured({ boards: [plan], pageInfo }), NORTH)).toBeDefined()
    expect(await listOf(structured({ boards: [plan], pageInfo }), '')).toBeUndefined()
  })
})

test('each list of boards is held to its own request, alone and with an id', () => {
  const call = (args: object, id?: unknown) => ({
    jsonrpc: '2.0',
    ...(id === undefined ? {} : { id }),
    method: 'tools/call',
    params: { name: 'trelloReadBoard', arguments: args },
  })
  const check = (body: unknown) =>
    checkBody(OFFICIAL_MCP_PROVIDERS.trello, new TextEncoder().encode(JSON.stringify(body)))
  const one = { action: 'list_by_workspace', workspaceId: `ari:cloud:trello::workspace/${NORTH}` }

  expect(check(call({ action: 'list' }, 7))).toEqual({
    allowed: true,
    calls: 1,
    boards: { id: 7, workspace: null },
  })
  expect(check(call(one, 'a'))).toMatchObject({ boards: { id: 'a', workspace: NORTH } })
  expect(check(call({ ...one, workspaceId: 'other' }, 7))).toMatchObject({
    boards: { workspace: '' },
  })
  for (const refused of [
    [call({ action: 'list' }, 7)],
    call({ action: 'list' }),
    call({ action: 'list' }, null),
  ])
    expect(check(refused)).toMatchObject({ allowed: false })
})
