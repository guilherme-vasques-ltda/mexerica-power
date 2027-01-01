import { describe, expect, test } from 'bun:test'

import { forwardChatCompletion } from './ai-gateway'
import { prepareChatPayload } from './context-budget'

type Json = Record<string, unknown>
const user = { role: 'user', content: 'Quais são as exceções?' }
const text = 'Registro de despesa com aprovação. '.repeat(11) + 'Exceto revisão técnica.'
const now = '2026-12-01T15:30:00.000Z'
const first = {
  memoryId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
  scope: 'team',
  updatedAt: now,
  text,
  type: 'fact',
  matchedBy: 'lexical',
}
const second = { ...first, memoryId: 'bbbbbbbbbbbbbbbbbbbbbbbb' }
const query = (rows: unknown[]) =>
  JSON.stringify({ ok: true, kind: 'search', query: 'despesa', note: 'Review.', results: rows })
const call = (id: string, name = 'memory_get') => ({
  id,
  type: 'function',
  function: { name, arguments: '{"query":"despesa"}' },
})
const assistant = (...calls: Json[]) => ({ role: 'assistant', content: null, tool_calls: calls })
const tool = (id: string, content: unknown) => ({ role: 'tool', tool_call_id: id, content })
const step = (id: string, result = query([first]), name?: string) => [
  assistant(call(id, name)),
  tool(id, result),
]
const chat = (messages: Json[]) => ({ model: 'route', messages })
const on = { enabled: true, hosted: false }
const reduce = (messages: Json[]) => prepareChatPayload(chat(messages), on)
const original = (messages: Json[]) => {
  const result = reduce(messages)

  expect(result.payload.messages).toBe(messages)
  expect(result.stats.saved_bytes).toBe(0)
  expect(result.body).toBe(JSON.stringify(chat(messages)))
}
const read = (messages: Json[], index = -1) =>
  JSON.parse(String(messages.at(index)?.content)) as {
    results: Json[]
    query: string
    note: string
  }

describe('visible memory search results in a single outgoing turn', () => {
  test.each(['memory_get', 'mcp__nuphos-tools__memory_get'])(
    'references only the duplicate from %s and preserves the full first record',
    (name) => {
      const other = { ...first, matchedBy: 'hybrid' }
      const messages = [
        user,
        ...step('a', query([first]), name),
        ...step('b', query([second, other]), name),
      ]
      const before = JSON.stringify(chat(messages))
      const result = reduce(messages)
      const view = result.payload.messages
      const projected = read(view)

      expect(read(view, 2).results[0]).toEqual(first)
      expect(projected).toMatchObject({ query: 'despesa', note: 'Review.' })
      expect(projected.results[0]).toEqual(second)
      expect(projected.results[1]).toMatchObject({
        memoryId: first.memoryId,
        scope: first.scope,
        matchedBy: 'hybrid',
        updatedAt: now,
        reference: expect.any(String),
      })
      expect(projected.results[1]?.text).toBeUndefined()
      expect(result.stats.saved_bytes).toBe(
        Buffer.byteLength(before) - Buffer.byteLength(result.body),
      )
      expect(result.stats.changed_results).toBe(1)
      expect(result.stats.saved_bytes).toBeGreaterThan(0)
      expect(JSON.stringify(chat(messages))).toBe(before)
      expect(JSON.parse(result.body)).toEqual(result.payload)
      expect(reduce(messages)).toEqual(result)
    },
  )

  test('rebuilds the window on compaction, rejection and independent concurrent requests', () => {
    const a = step('a')
    const b = step('b')
    const c = step('c')
    const twice = reduce([user, ...a, ...b, ...c])

    expect(twice.stats.changed_results).toBe(2)
    expect(read(twice.payload.messages, 2).results[0]).toEqual(first)
    const smaller = reduce([user, ...b, ...c])

    expect(smaller.stats.changed_results).toBe(1)
    expect(read(smaller.payload.messages, 2).results[0]).toEqual(first)
    original([user, ...c])
    original([user, ...a, user, ...b])
    original([user, ...a, { role: 'system', content: 'compacted' }, ...b])
    original([user, ...a, { ...b[0], content: [{ type: 'compaction' }] }, b[1]!])
    original([user, ...a, ...step('other', query([second])), ...b])
    original([user, ...a, ...step('c', '{"ok":false,"error":"denied"}'), ...b])
    original([user, ...a, ...step('d', query([])), ...b])
    original([user, ...a, ...step('e', query([first]), 'other'), ...b])
    original([...a, ...b])
    original([user, assistant(call('a'), call('b')), a[1]!, b[1]!])
    original([user, ...a, assistant(call('b'), call('c')), b[1]!])
    original([user, ...a, ...a])
  })

  test.each([
    { memoryId: 'other' },
    { memoryId: '' },
    { updatedAt: '2026-12-02T15:30:00.000Z' },
    { updatedAt: undefined },
    { updatedAt: 'unknown' },
    { text: text + ' Correction.' },
    { scope: 'personal' },
    { type: 'habit' },
    { stale: true },
    { revision: 2 },
    { categories: ['office'] },
    { source: 'external' },
    { reference: 'already referenced' },
  ])('retains changed attributes %j', (change) => {
    original([user, ...step('a'), ...step('b', query([{ ...first, ...change }]))])
  })

  test.each([
    { stale: true },
    { validUntil: now },
    { expiresAt: now },
    { scope: undefined },
    { text: undefined },
    { updatedAt: undefined },
  ])('retains incomplete, stale or expiring rows %j', (change) => {
    const reply = query([{ ...first, ...change }])

    original([user, ...step('a', reply), ...step('b', reply)])
  })

  test.each([
    '{',
    '{"ok":false,"kind":"search","results":[]}',
    JSON.stringify({ kind: 'record', ok: true, ...first }),
    JSON.stringify({ kind: 'gene', ok: true, ...first }),
    JSON.stringify({ ok: true, kind: 'search', results: [first] }, null, 2),
    query([{ ...first, text: 'a'.repeat(130 * 1024) }]),
    query([null, 'invalid', { text }]),
    query(Array.from({ length: 21 }, () => first)),
  ])('skips unsupported or malformed results %#', (result) => {
    original([user, ...step('a', result), ...step('b', result)])
  })

  test('does not run for hosted output, disabled budget, another tool or invalid history', () => {
    const messages = [user, ...step('a'), ...step('b')]
    const request = chat(messages)

    expect(prepareChatPayload(request, { ...on, hosted: true }).payload).toBe(request)
    expect(prepareChatPayload(request, { ...on, enabled: false }).payload).toBe(request)
    original([user, ...step('a', query([first]), 'mcp__outsider__memory_get'), ...step('b')])
    original([user, ...step('a'), ...step('b'), tool('unknown', '')])
    original([
      user,
      ...step('a'),
      assistant(call('b')),
      { ...tool('b', query([first])), name: 'x' },
    ])
  })

  test('composes with L2 cuts without hiding the original or changing the accounting', () => {
    const long = step('large', 'frase com espaço '.repeat(10_000), 'read')
    const messages = [user, ...long, ...step('a'), ...step('b')]
    const result = reduce(messages)

    expect(result.stats.changed_results).toBe(2)
    expect(result.stats.saved_bytes).toBe(
      Buffer.byteLength(JSON.stringify(chat(messages))) - Buffer.byteLength(result.body),
    )
    expect(read(result.payload.messages, -3).results[0]).toEqual(first)
    expect(read(result.payload.messages).results[0]?.reference).toBeDefined()
  })
})

test('gateway sends a reference only for completed visible searches with the switch on', async () => {
  const messages = [user, ...step('a'), ...step('b')]
  const sent: Json[][] = []
  const upstream = (async (_url: string | URL | Request, init?: RequestInit) => {
    if (typeof init?.body !== 'string') throw new Error('Expected JSON payload')
    const request = JSON.parse(init.body) as { messages: Json[][][number] }

    sent.push(request.messages)

    return Response.json({
      id: 'test',
      object: 'chat.completion',
      created: 1,
      model: 'local',
      choices: [{ index: 0, message: { role: 'assistant', content: 'ok' } }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, cost: 0 },
    })
  }) as typeof fetch

  for (const enabled of [false, true]) {
    const reply = await forwardChatCompletion({
      settings: {
        enabled: true,
        url: 'https://gateway.invalid/compat',
        token: 'test',
        routes: [{ id: 'local', route: 'dynamic/local' }],
        allowedUsers: [],
        dailyRequestsPerPerson: 100,
        dailyTokensPerPerson: 100000,
        maxOutputTokens: 100,
        dailyUsd: 20,
        estimate: { input: 1, output: 2 },
        l2Prune: enabled,
        stablePrefix: true,
        hostedTools: false,
        hostedToolWorstCaseTokens: 0,
        hostedToolWorstCaseUsd: 0,
        imageTokens: 10_000,
      },
      store: {
        reserve: () => Promise.resolve('held' as const),
        spentUsd: () => Promise.resolve(0),
        record: () => Promise.resolve(),
      },
      caller: { userId: 'viewer', teamId: 'test', plan: 'power' },
      body: { model: 'local', messages },
      fetch: upstream,
    })

    expect(reply.status).toBe(200)
  }
  expect(sent).toHaveLength(2)
  expect(read(sent[0]!).results[0]).toEqual(first)
  expect(read(sent[1]!, 2).results[0]).toEqual(first)
  expect(read(sent[1]!).results[0]?.reference).toBeDefined()
  expect(read(messages).results[0]).toEqual(first)
})

test('retains the exact serialized prefix after another user request without reusing its evidence', () => {
  const turn = [
    { role: 'system', content: 'private' },
    user,
    ...step('a'),
    ...step('b'),
    { role: 'assistant', content: 'answer' },
  ]
  const old = reduce(turn).payload.messages
  const expanded = reduce([...turn, user, ...step('c'), ...step('d')]).payload.messages

  expect(read(old, -2).results[0]?.reference).toBeDefined()
  expect(JSON.stringify(expanded.slice(0, turn.length))).toBe(JSON.stringify(old))
  expect(read(expanded, -3).results[0]).toEqual(first)
  expect(read(expanded).results[0]?.reference).toBeDefined()
})

test('L2 pressure on a later turn leaves a large native search and its reference stable', () => {
  const record = { ...first, text: 'Exceção publicada no registro anterior. '.repeat(600) }
  const large = query([record])
  const turn = [
    user,
    ...step('a', large),
    ...step('b', large),
    { role: 'assistant', content: 'answer' },
  ]
  const old = reduce(turn).payload.messages
  const next = reduce([
    ...turn,
    { role: 'user', content: 'outra pergunta '.repeat(9200) },
    ...step('c', large),
    ...step('d', large),
  ])

  expect(next.stats.before_bytes).toBeGreaterThan(96 * 1024)
  expect(next.stats.changed_results).toBe(2)
  expect(read(next.payload.messages, 2).results[0]).toEqual(record)
  expect(JSON.stringify(next.payload.messages.slice(0, turn.length))).toBe(JSON.stringify(old))
  expect(read(next.payload.messages, -3).results[0]).toEqual(record)
})

test('does not reuse a reference across viewers, during correction or after a revocation', () => {
  const corrected = { ...first, text: 'Corrigida. ' + text, updatedAt: '2026-12-01T17:00:00.000Z' }
  const other = { ...first, scope: 'personal' }
  const old = [user, ...step('a'), ...step('b')]
  const result = reduce([
    ...old,
    { role: 'user', name: 'another-viewer', content: 'A mesma regra?' },
    ...step('c', query([other])),
    ...step('d', query([corrected])),
    ...step('e', '{"ok":false,"error":"denied"}'),
    ...step('f', query([corrected])),
  ])

  expect(result.stats.changed_results).toBe(1)
  expect(read(result.payload.messages, 7).results[0]).toEqual(other)
  expect(read(result.payload.messages, 9).results[0]).toEqual(corrected)
  expect(result.payload.messages[11]!.content).toBe('{"ok":false,"error":"denied"}')
  expect(read(result.payload.messages, 13).results[0]).toEqual(corrected)
})

test('requires the same speaking agent even in adjacent completed search steps', () => {
  const a = step('a')
  const b = step('b')

  original([user, { ...a[0], name: 'first-agent' }, a[1]!, { ...b[0], name: 'other-agent' }, b[1]!])
})
