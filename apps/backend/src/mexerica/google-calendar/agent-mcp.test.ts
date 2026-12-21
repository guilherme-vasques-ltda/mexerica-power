import { expect, test } from 'bun:test'

import { createMemoryElicitationStore } from '../mcp-extras/elicitation-store'

import { listCalendars, listEvents } from './agent-mcp'

import type { AgentCalendarConfirmation } from './agent-mcp-elicitation'
import type { GoogleFetch } from './google-http'

const bearer = 'calendar-fixture-bearer'
const freshBearer = 'renewed-calendar-fixture-bearer'
const approvalState = 'fixture-request-binding'
const range = { from: '2026-08-02T09:00:00+02:00', to: '2026-08-02T18:00:00+02:00', limit: 10 }
const scheduled = {
  id: 'fixture-event',
  summary: 'Fixture appointment',
  start: { dateTime: range.from },
  end: { dateTime: range.to },
}
const approvedResponse = {
  resultType: 'complete',
  structuredContent: { calendars: [{ id: 'fixture-calendar' }] },
}
const challenge = {
  resultType: 'input_required',
  requestState: approvalState,
  inputRequests: {
    approval_choice: {
      method: 'elicitation/create',
      params: {
        mode: 'form',
        message: 'Fixture approval request',
        requestedSchema: {
          type: 'object',
          required: ['approval_choice'],
          properties: {
            approval_choice: {
              type: 'string',
              title: 'Fixture approval question',
              enum: ['ALLOW_ONCE', 'ALLOW_TOOL_ALWAYS', 'DENY_ONCE'],
              enumNames: ['Allow once', 'Always allow', 'Decline'],
              default: 'ALLOW_ONCE',
            },
          },
        },
      },
    },
  },
}

const reply = (result: unknown, id = 1) => Response.json({ jsonrpc: '2.0', id, result })
const complete = (data: unknown) => reply({ resultType: 'complete', structuredContent: data })

type RpcRequest = {
  url: string
  init: RequestInit
  id: number
  method: string
  params: {
    name: string
    arguments: Record<string, unknown>
    _meta: Record<string, unknown>
    requestState?: string
    inputResponses?: unknown
  }
}

function fakeFetch(handler: (request: RpcRequest) => Response | Promise<Response>) {
  const calls: RpcRequest[] = []
  const fetchImpl: GoogleFetch = async (url, init) => {
    if (typeof init.body !== 'string') throw new Error('Unexpected fixture request body')
    const rpc = JSON.parse(init.body) as Omit<RpcRequest, 'url' | 'init'>
    const request = { url, init, ...rpc }

    calls.push(request)

    return await handler(request)
  }

  return { calls, fetchImpl }
}

const noOpPause = () => () => {}

function confirmationFixture(
  options: { reauthorize?: () => Promise<string>; signal?: AbortSignal } = {},
) {
  const store = createMemoryElicitationStore()
  const { promise: cardReady, resolve: cardCreated } =
    Promise.withResolvers<Awaited<ReturnType<typeof store.create>>>()
  const context: AgentCalendarConfirmation = {
    teamId: 'fixture-team',
    sessionId: 'fixture-session',
    userId: 'fixture-user',
    locale: 'pt-BR',
    signal: options.signal,
    reauthorize: options.reauthorize ?? (() => Promise.resolve(freshBearer)),
    store: {
      ...store,
      waitForDecision: (input) => store.waitForDecision({ ...input, pollMs: 5 }),
      async create(input) {
        const card = await store.create(input)

        cardCreated(card)

        return card
      },
    },
    pauseTurn: noOpPause,
  }

  return { cardReady, context, store }
}

test('lists calendar pages over the fixed stateless MCP endpoint without inferring access', async () => {
  const { fetchImpl, calls } = fakeFetch(({ params }) =>
    params.arguments.pageToken
      ? reply({
          content: [{ type: 'text', text: JSON.stringify({ calendars: [{ id: 'second' }] }) }],
        })
      : complete({
          nextPageToken: 'fixture-next',
          calendars: [{ id: 'first', summary: 'First', primary: true, accessRole: 'owner' }],
        }),
  )

  expect(await listCalendars(bearer, fetchImpl)).toEqual([
    { id: 'first', summary: 'First' },
    { id: 'second' },
  ])
  expect(calls.map(({ params }) => params.arguments)).toEqual([
    { pageSize: 250 },
    { pageSize: 250, pageToken: 'fixture-next' },
  ])
  expect(calls.map(({ url }) => url)).toEqual([
    'https://calendarmcp.googleapis.com/mcp/v1',
    'https://calendarmcp.googleapis.com/mcp/v1',
  ])
  const first = calls[0]!
  const headers = new Headers(first.init.headers)

  expect(first.init.method).toBe('POST')
  expect(first.init.redirect).toBe('error')
  expect(first.init.signal).toBeInstanceOf(AbortSignal)
  expect(headers.get('authorization')).toBe(`Bearer ${bearer}`)
  expect(headers.get('accept')).toBe('application/json, text/event-stream')
  expect(headers.get('mcp-protocol-version')).toBe('2026-07-28')
  expect(first.method).toBe('tools/call')
  expect(first.params.name).toBe('list_calendars')
  expect(first.params._meta).toMatchObject({
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientCapabilities': {},
  })
})

test('reads SSE without waiting for EOF and keeps event window and paging arguments', async () => {
  let cancelled = false
  const { fetchImpl, calls } = fakeFetch(({ id, params }) => {
    if (params.arguments.pageToken)
      return complete({ events: [{ id: 'cancelled', status: 'cancelled' }], accessRole: 'reader' })
    const result = {
      jsonrpc: '2.0',
      id,
      result: {
        resultType: 'complete',
        structuredContent: {
          events: [scheduled],
          accessRole: 'reader',
          nextPageToken: 'fixture-next',
        },
      },
    }
    const stream = new ReadableStream({
      start(controller) {
        const encoder = new TextEncoder()

        controller.enqueue(encoder.encode(': keep-alive\r\n\r\ndata: '))
        controller.enqueue(encoder.encode(`${JSON.stringify(result)}\r\n\r\n`))
      },
      cancel() {
        cancelled = true
      },
    })

    return new Response(stream, { headers: { 'content-type': 'text/event-stream; charset=utf-8' } })
  })

  expect(await listEvents(bearer, 'fixture-calendar', range, fetchImpl)).toEqual({
    items: [scheduled],
    truncated: false,
  })
  expect(cancelled).toBe(true)
  expect(calls.map(({ params }) => params.name)).toEqual(['list_events', 'list_events'])
  expect(calls[0]!.params.arguments).toMatchObject({
    calendarId: 'fixture-calendar',
    startTime: range.from,
    endTime: range.to,
    orderBy: 'startTime',
  })
  expect(calls[1]!.params.arguments.pageToken).toBe('fixture-next')
})

test('does not claim completeness with unknown access, series masters, or an unfinished page stream', async () => {
  const repeated = fakeFetch(() =>
    complete({
      events: [{ ...scheduled, recurrence: ['RRULE:FREQ=WEEKLY'] }],
      nextPageToken: 'repeated',
    }),
  )
  const exhausted = fakeFetch(() => complete({ calendars: [], nextPageToken: 'repeated' }))

  expect(await listEvents(bearer, 'fixture-calendar', range, repeated.fetchImpl)).toEqual({
    items: [],
    truncated: true,
  })
  expect(repeated.calls).toHaveLength(2)
  await expect(listCalendars(bearer, exhausted.fetchImpl)).rejects.toMatchObject({
    reason: 'mcp_calendar_pagination_incomplete',
  })
  expect(exhausted.calls).toHaveLength(2)
  const limited = fakeFetch(() =>
    complete({ events: [scheduled], accessRole: 'owner', nextPageToken: 'next' }),
  )

  expect(
    await listEvents(bearer, 'fixture-calendar', { ...range, limit: 1 }, limited.fetchImpl),
  ).toEqual({
    items: [scheduled],
    truncated: true,
  })
  expect(limited.calls).toHaveLength(1)
  await expect(listEvents(bearer, 'primary', range, limited.fetchImpl)).rejects.toMatchObject({
    reason: 'mcp_invalid_calendar',
  })
  expect(limited.calls).toHaveLength(1)
})

test('returns safe errors without fallback, redirects, RPC text, or silent approval', async () => {
  const cases = [
    [() => reply(challenge), 'mcp_confirmation_required'],
    [
      () =>
        Response.json({ jsonrpc: '2.0', id: 1, error: { code: -32021, message: approvalState } }),
      'mcp_confirmation_required',
    ],
    [
      () =>
        reply({
          ...approvedResponse,
          isError: true,
          content: [{ type: 'text', text: approvalState }],
        }),
      'mcp_tool_failed',
    ],
    [() => reply(approvedResponse, 9), 'mcp_invalid_response'],
    [() => complete({ items: [{ id: 'rest-shape' }] }), 'mcp_invalid_response'],
    [() => new Response(approvalState, { status: 429 }), 'mcp_http_error'],
    [
      () => new Response('', { status: 307, headers: { location: 'https://example.invalid' } }),
      'mcp_redirect',
    ],
  ] as const

  for (const [respond, reason] of cases) {
    const { fetchImpl, calls } = fakeFetch(respond)

    await expect(listCalendars(bearer, fetchImpl)).rejects.toMatchObject({ reason })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.params.requestState).toBeUndefined()
    expect(calls[0]!.params.inputResponses).toBeUndefined()
  }
})

test('cancels an incomplete stream when the turn is cancelled', async () => {
  const controller = new AbortController()
  const { context } = confirmationFixture({ signal: controller.signal })
  let cancelled = false
  const { fetchImpl } = fakeFetch(() => {
    const stream = new ReadableStream({
      start() {
        setTimeout(() => controller.abort(), 0)
      },
      cancel() {
        cancelled = true
      },
    })

    return new Response(stream, { headers: { 'content-type': 'text/event-stream' } })
  })

  await expect(listCalendars(bearer, fetchImpl, context)).rejects.toMatchObject({
    reason: 'mcp_timeout',
  })
  expect(cancelled).toBe(true)
})

test('retries the exact request only after the requesting person explicitly approves once', async () => {
  const { fetchImpl, calls } = fakeFetch(({ id }) =>
    reply(id === 1 ? challenge : approvedResponse, id),
  )
  let revalidated = false
  const { context, cardReady, store } = confirmationFixture({
    reauthorize() {
      revalidated = true

      return Promise.resolve(freshBearer)
    },
  })
  const pending = listCalendars(bearer, fetchImpl, context)
  const card = await cardReady
  const scope = {
    teamId: card.teamId,
    sessionId: card.sessionId,
    id: card._id,
    action: 'accept' as const,
  }

  expect(calls).toHaveLength(1)
  expect(new Headers(calls[0]!.init.headers).get('accept-language')).toBe('pt-BR')
  expect(calls[0]!.params._meta['io.modelcontextprotocol/clientCapabilities']).toEqual({
    elicitation: { form: {} },
  })
  expect(JSON.stringify(card)).not.toContain(approvalState)
  expect(JSON.stringify(card)).not.toContain(bearer)
  expect(card.fields).toEqual([
    {
      key: 'approval_choice',
      type: 'string',
      description: '',
      label: 'Fixture approval question',
      required: true,
      options: [
        { value: 'ALLOW_ONCE', label: 'Allow once' },
        { value: 'DENY_ONCE', label: 'Decline' },
      ],
    },
  ])
  expect(
    await store.decide({
      ...scope,
      actorUserId: 'another-fixture-user',
      content: { approval_choice: 'ALLOW_ONCE' },
    }),
  ).toEqual({ ok: false, code: 'forbidden' })
  expect(calls).toHaveLength(1)
  expect(
    (
      await store.decide({
        ...scope,
        actorUserId: context.userId,
        content: { approval_choice: 'ALLOW_ONCE' },
      })
    ).ok,
  ).toBe(true)
  expect(await pending).toEqual([{ id: 'fixture-calendar' }])
  expect(revalidated).toBe(true)
  expect(calls).toHaveLength(2)
  expect(calls[1]!.params).toEqual({
    ...calls[0]!.params,
    requestState: approvalState,
    inputResponses: {
      approval_choice: { action: 'accept', content: { approval_choice: 'ALLOW_ONCE' } },
    },
  })
  expect(new Headers(calls[1]!.init.headers).get('authorization')).toBe(`Bearer ${freshBearer}`)
})

test('denial, missing or persistent approval, and revoked authorization do not repeat the request', async () => {
  for (const [action, choice] of [
    ['decline', undefined],
    ['accept', undefined],
    ['accept', 'DENY_ONCE'],
    ['accept', 'ALLOW_TOOL_ALWAYS'],
    ['accept', 'ALLOW_ONCE'],
  ] as const) {
    const { fetchImpl, calls } = fakeFetch(() => reply(challenge))
    const { context, store, cardReady } = confirmationFixture({
      reauthorize: () => Promise.reject(new Error('fixture-revoked')),
    })
    const pending = listCalendars(bearer, fetchImpl, context)
    const card = await cardReady

    await store.decide({
      teamId: card.teamId,
      sessionId: card.sessionId,
      id: card._id,
      actorUserId: context.userId,
      action,
      ...(choice ? { content: { approval_choice: choice } } : {}),
    })
    await expect(pending).rejects.toMatchObject({ reason: 'mcp_confirmation_required' })
    expect(calls).toHaveLength(1)
  }
})

test('a second challenge never reuses the decision, and a cancelled turn never posts one', async () => {
  for (const cancel of [false, true]) {
    const controller = new AbortController()
    const { context, cardReady, store } = confirmationFixture({ signal: controller.signal })
    const { fetchImpl, calls } = fakeFetch(({ id }) => reply(challenge, id))
    const pending = listCalendars(bearer, fetchImpl, context)
    const card = await cardReady
    const scope = { teamId: card.teamId, sessionId: card.sessionId, id: card._id }

    if (cancel) controller.abort()
    else {
      const decision = await store.decide({
        ...scope,
        actorUserId: context.userId,
        action: 'accept',
        content: { approval_choice: 'ALLOW_ONCE' },
      })

      expect(decision.ok).toBe(true)
    }
    await expect(pending).rejects.toMatchObject({ reason: 'mcp_confirmation_required' })
    expect(calls).toHaveLength(cancel ? 1 : 2)
    expect((await store.get(scope.teamId, scope.sessionId, scope.id))?.status).toBe(
      cancel ? 'cancelled' : 'accepted',
    )
  }
})
