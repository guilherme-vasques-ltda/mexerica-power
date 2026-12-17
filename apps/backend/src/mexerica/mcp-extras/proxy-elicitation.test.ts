import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { createTurnWatchdog } from '@/mexerica/turn-guards/turn-watchdog'

import { createMemoryElicitationStore } from './elicitation-store'
import { interceptMcpProxyResponse, negotiateInitializeBody } from './proxy-elicitation'
import { registerConversationWatchdog } from './turn-timeout-pause'

import type { McpProxyFetch } from '@/lib/mcp/proxy'

const SERVER = {
  _id: new ObjectId('64b5f1c2e4b0a1d2c3e4f501'),
  name: 'github',
  url: 'https://mcp.example.com/mcp',
}

const AGENT = {
  userId: 'user-1',
  sessionId: 'conv-1',
  conversationOwnerUserId: 'user-1',
}

describe('negotiateInitializeBody', () => {
  const initRaw = new TextEncoder().encode(
    JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26', capabilities: { roots: {} } },
    }),
  )

  test('injects elicitation capability and 2025-11-25 only for interactive human turns on legacy servers', async () => {
    const humanOut = await negotiateInitializeBody({
      body: initRaw,
      boundaryKind: 'legacy',
      ordinaryForward: false,
      agent: AGENT,
      teamId: 'team-1',
      isInteractiveHumanTurn: async () => true,
    })
    const parsed = JSON.parse(new TextDecoder().decode(humanOut))

    expect(parsed.params.protocolVersion).toBe('2025-11-25')
    expect(parsed.params.capabilities).toEqual({ roots: {}, elicitation: { form: {}, url: {} } })

    const headlessOut = await negotiateInitializeBody({
      body: initRaw,
      boundaryKind: 'legacy',
      ordinaryForward: false,
      agent: AGENT,
      teamId: 'team-1',
      isInteractiveHumanTurn: async () => false,
    })

    expect(
      JSON.parse(new TextDecoder().decode(headlessOut)).params.capabilities.elicitation,
    ).toBeUndefined()

    const queryOut = await negotiateInitializeBody({
      body: initRaw,
      boundaryKind: 'query',
      ordinaryForward: false,
      agent: AGENT,
      teamId: 'team-1',
      isInteractiveHumanTurn: async () => true,
    })

    expect(queryOut).toBe(initRaw)
  })
})

describe('interceptMcpProxyResponse', () => {
  test('handles SSE form elicitation, pauses watchdog, sends keep-alive, and posts human answer back', async () => {
    const store = createMemoryElicitationStore()
    const watchdog = createTurnWatchdog()
    const unregister = registerConversationWatchdog('team-1', 'conv-1', watchdog)
    const frames: Record<string, unknown>[] = []
    const postedPayloads: unknown[] = []
    const encoder = new TextEncoder()

    let sseController!: ReadableStreamDefaultController<Uint8Array>
    const upstreamStream = new ReadableStream<Uint8Array>({
      start(controller) {
        sseController = controller
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({
              jsonrpc: '2.0',
              id: 'elic-1',
              method: 'elicitation/create',
              params: {
                mode: 'form',
                message: 'Provide release tag',
                requestedSchema: {
                  type: 'object',
                  required: ['tag'],
                  properties: { tag: { type: 'string', minLength: 2 } },
                },
              },
            })}\n\n`,
          ),
        )
      },
    })

    const fetchUpstream: McpProxyFetch = (async (_url, init) => {
      postedPayloads.push(JSON.parse(String(init?.body ?? '{}')))
      sseController.enqueue(
        encoder.encode(
          `data: ${JSON.stringify({
            jsonrpc: '2.0',
            id: 42,
            result: { content: [{ type: 'text', text: 'tagged' }] },
          })}\n\n`,
        ),
      )
      sseController.close()

      return new Response(null, { status: 202 })
    }) as McpProxyFetch

    const res = await interceptMcpProxyResponse({
      upstream: new Response(upstreamStream, {
        status: 200,
        headers: { 'content-type': 'text/event-stream', 'mcp-session-id': 'up-1' },
      }),
      method: 'POST',
      callId: 42,
      toolName: 'create_release',
      server: SERVER,
      teamId: 'team-1',
      agent: AGENT,
      requestHeaders: new Headers({ authorization: 'Bearer secret' }),
      locale: 'en',
      signal: new AbortController().signal,
      fetchUpstream,
      deps: {
        store,
        isInteractiveHumanTurn: async () => true,
        keepAliveMs: 25,
        pauseTurn: (p) => {
          frames.push({ state: 'pending', id: p.elicitationId })
          const release = watchdog.humanWait()

          return () => {
            frames.push({ state: 'resolved', id: p.elicitationId })
            release()
          }
        },
      },
    })

    const readPromise = res.text()

    await new Promise((r) => setTimeout(r, 70))
    expect(watchdog.status().waitingOnHuman).toBe(true)
    expect(watchdog.checkStall()).toBe('exempt')

    const pending = await store.listPending('team-1', 'conv-1', 'user-1')

    expect(pending).toHaveLength(1)
    expect(pending[0]?.mode).toBe('form')

    await store.decide({
      teamId: 'team-1',
      sessionId: 'conv-1',
      id: pending[0]!._id,
      actorUserId: 'user-1',
      action: 'accept',
      content: { tag: 'v1.2.3' },
    })

    const sseText = await readPromise

    unregister()
    expect(watchdog.status().waitingOnHuman).toBe(false)
    expect(sseText).toContain(': keep-alive')
    expect(sseText).toContain('"tagged"')
    expect(postedPayloads).toEqual([
      { jsonrpc: '2.0', id: 'elic-1', result: { action: 'accept', content: { tag: 'v1.2.3' } } },
    ])
    expect(frames.map((f) => f.state)).toEqual(['pending', 'resolved'])
  })

  test('rejects elicitation/create when not in interactive human turn with -32600', async () => {
    const store = createMemoryElicitationStore()
    const posted: unknown[] = []
    const encoder = new TextEncoder()
    const upstream = new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                jsonrpc: '2.0',
                id: 9,
                method: 'elicitation/create',
                params: { mode: 'url', message: 'Login', url: 'https://example.com/oauth' },
              })}\n\n`,
            ),
          )
          c.close()
        },
      }),
      { status: 200, headers: { 'content-type': 'text/event-stream' } },
    )

    const res = await interceptMcpProxyResponse({
      upstream,
      method: 'POST',
      callId: 7,
      server: SERVER,
      teamId: 'team-1',
      agent: AGENT,
      requestHeaders: new Headers(),
      locale: 'en',
      signal: new AbortController().signal,
      fetchUpstream: (async (_u, init) => {
        posted.push(JSON.parse(String(init?.body ?? '{}')))

        return new Response(null, { status: 202 })
      }) as McpProxyFetch,
      deps: { store, isInteractiveHumanTurn: async () => false },
    })

    await res.text()
    expect(posted[0]).toMatchObject({ jsonrpc: '2.0', id: 9, error: { code: -32600 } })
    expect(await store.listPending('team-1', 'conv-1', 'user-1')).toHaveLength(0)
  })

  test('auto-completes open URL elicitation on notifications/elicitation/complete and handles abort cancellation', async () => {
    const store = createMemoryElicitationStore()
    const posted: unknown[] = []
    const encoder = new TextEncoder()
    let sseCtrl!: ReadableStreamDefaultController<Uint8Array>

    const res = await interceptMcpProxyResponse({
      upstream: new Response(
        new ReadableStream({
          start(c) {
            sseCtrl = c
            c.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({
                  jsonrpc: '2.0',
                  id: 11,
                  method: 'elicitation/create',
                  params: {
                    mode: 'url',
                    elicitationId: 'remote-oauth-1',
                    message: 'Authorize',
                    url: 'https://auth.example.com/start',
                  },
                })}\n\n`,
              ),
            )
          },
        }),
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      ),
      method: 'POST',
      callId: 100,
      server: SERVER,
      teamId: 'team-1',
      agent: AGENT,
      requestHeaders: new Headers(),
      locale: 'en',
      signal: new AbortController().signal,
      fetchUpstream: (async (_u, init) => {
        posted.push(JSON.parse(String(init?.body ?? '{}')))
        sseCtrl.close()

        return new Response(null, { status: 202 })
      }) as McpProxyFetch,
      deps: { store, isInteractiveHumanTurn: async () => true, pauseTurn: () => () => undefined },
    })

    const read = res.text()

    await new Promise((r) => setTimeout(r, 30))
    sseCtrl.enqueue(
      encoder.encode(
        `data: ${JSON.stringify({
          jsonrpc: '2.0',
          method: 'notifications/elicitation/complete',
          params: { elicitationId: 'remote-oauth-1' },
        })}\n\n`,
      ),
    )

    await read
    expect(posted).toEqual([{ jsonrpc: '2.0', id: 11, result: { action: 'accept' } }])
    expect(await store.listPending('team-1', 'conv-1', 'user-1')).toHaveLength(0)

    // Abort / Stop test
    const abortCtrl = new AbortController()
    const abortPosted: unknown[] = []
    let abortSse!: ReadableStreamDefaultController<Uint8Array>
    const abortRes = await interceptMcpProxyResponse({
      upstream: new Response(
        new ReadableStream({
          start(c) {
            abortSse = c
            c.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({
                  jsonrpc: '2.0',
                  id: 22,
                  method: 'elicitation/create',
                  params: { mode: 'url', message: 'Wait', url: 'https://auth.example.com/wait' },
                })}\n\n`,
              ),
            )
          },
        }),
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      ),
      method: 'POST',
      callId: 200,
      server: SERVER,
      teamId: 'team-1',
      agent: AGENT,
      requestHeaders: new Headers(),
      locale: 'en',
      signal: abortCtrl.signal,
      fetchUpstream: (async (_u, init) => {
        abortPosted.push(JSON.parse(String(init?.body ?? '{}')))

        return new Response(null, { status: 202 })
      }) as McpProxyFetch,
      deps: { store, isInteractiveHumanTurn: async () => true, pauseTurn: () => () => undefined },
    })

    const abortRead = abortRes.text()

    await new Promise((r) => setTimeout(r, 30))
    abortCtrl.abort()
    await new Promise((r) => setTimeout(r, 30))
    abortSse.close()
    await abortRead
    expect(abortPosted).toContainEqual({ jsonrpc: '2.0', id: 22, result: { action: 'cancel' } })
    expect(abortPosted).toContainEqual({
      jsonrpc: '2.0',
      method: 'notifications/cancelled',
      params: { requestId: 200, reason: 'Turn cancelled by user' },
    })
  })

  test('intercepts -32042 URLElicitationRequiredError, presents sequential cards, and invalidates prompts on notification', async () => {
    const store = createMemoryElicitationStore()
    let invalidated: [string, string] | null = null

    const jsonRes = await interceptMcpProxyResponse({
      upstream: Response.json({
        jsonrpc: '2.0',
        id: 55,
        error: {
          code: -32042,
          message: 'URL elicitation required',
          data: {
            elicitations: [
              { mode: 'url', message: 'Step 1', url: 'https://auth.example.com/1' },
              { mode: 'url', message: 'Step 2', url: 'https://auth.example.com/2' },
            ],
          },
        },
      }),
      method: 'POST',
      callId: 55,
      server: SERVER,
      teamId: 'team-1',
      agent: AGENT,
      requestHeaders: new Headers(),
      locale: 'en',
      signal: new AbortController().signal,
      deps: {
        store,
        isInteractiveHumanTurn: async () => true,
        keepAliveMs: 20,
        pauseTurn: () => () => undefined,
      },
    })

    const textPromise = jsonRes.text()

    await new Promise((r) => setTimeout(r, 30))
    const first = await store.listPending('team-1', 'conv-1', 'user-1')

    expect(first).toHaveLength(1)
    await store.decide({
      teamId: 'team-1',
      sessionId: 'conv-1',
      id: first[0]!._id,
      actorUserId: 'user-1',
      action: 'accept',
    })

    await new Promise((r) => setTimeout(r, 30))
    const second = await store.listPending('team-1', 'conv-1', 'user-1')

    expect(second).toHaveLength(1)
    await store.decide({
      teamId: 'team-1',
      sessionId: 'conv-1',
      id: second[0]!._id,
      actorUserId: 'user-1',
      action: 'accept',
    })

    const payload = JSON.parse((await textPromise).trim())

    expect(payload.id).toBe(55)
    expect(payload.result.structuredContent).toMatchObject({
      elicitationStatus: 'opened',
      openedCount: 2,
      totalCount: 2,
    })

    const encoder = new TextEncoder()
    const notifyRes = await interceptMcpProxyResponse({
      upstream: new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/prompts/list_changed' })}\n\n`,
              ),
            )
            c.close()
          },
        }),
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      ),
      method: 'GET',
      callId: undefined,
      server: SERVER,
      teamId: 'team-1',
      agent: AGENT,
      requestHeaders: new Headers(),
      locale: 'en',
      signal: new AbortController().signal,
      deps: {
        store,
        invalidatePrompts: (t, s) => {
          invalidated = [t, s]
        },
      },
    })

    await notifyRes.text()
    expect(invalidated as [string, string] | null).toEqual(['team-1', SERVER._id.toHexString()])
  })

  test('rejects elicitation/create via GET stream without active tools/call with -32600 and creates 0 cards', async () => {
    const store = createMemoryElicitationStore()
    const posted: unknown[] = []
    const encoder = new TextEncoder()
    const getRes = await interceptMcpProxyResponse({
      upstream: new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({
                  jsonrpc: '2.0',
                  id: 303,
                  method: 'elicitation/create',
                  params: { mode: 'url', message: 'Login', url: 'https://example.com/oauth' },
                })}\n\n`,
              ),
            )
            c.close()
          },
        }),
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      ),
      method: 'GET',
      callId: undefined,
      server: SERVER,
      teamId: 'team-1',
      agent: AGENT,
      requestHeaders: new Headers(),
      locale: 'en',
      signal: new AbortController().signal,
      fetchUpstream: (async (_u, init) => {
        posted.push(JSON.parse(String(init?.body ?? '{}')))

        return new Response(null, { status: 202 })
      }) as McpProxyFetch,
      deps: { store, isInteractiveHumanTurn: async () => true },
    })

    await getRes.text()
    expect(posted).toEqual([
      {
        jsonrpc: '2.0',
        id: 303,
        error: {
          code: -32600,
          message: 'Elicitation is only permitted during an active MCP tool call.',
        },
      },
    ])
    expect(await store.listPending('team-1', 'conv-1', 'user-1')).toHaveLength(0)
  })
})
