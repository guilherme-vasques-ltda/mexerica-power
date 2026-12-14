import { describe, expect, test } from 'bun:test'

import { createRestAdapters } from './rest'

import type { Target } from './adapter'
import type { RestTransport } from './rest'

const token = 'test-secret-never-a-real-key'
const target: Target = { provider: 'capy', project: 'project_1' }
const C = 'captain_1'
const captain = (extra: Record<string, unknown> = {}) => ({
  id: C,
  projectId: 'project_1',
  name: 'Mexerica Powers',
  status: 'waiting',
  archived: false,
  needsYou: true,
  avatar: { kind: 'emoji', value: '🍊', background: 'orange' },
  ask: { key: 'k', kind: 'conversation', text: 'Can I merge?', causeKey: null },
  ...extra,
})
const message = (id: string, source: string, text: string, authorName?: string) => ({
  id,
  source,
  text,
  createdAt: '2026-12-14T03:00:00.000Z',
  ...(authorName ? { authorName } : {}),
})
const refused = () =>
  new Response('{}', { status: 400, headers: { 'content-type': 'application/json' } })
const cursor = (n: number) => `0000000000000${String(n).padStart(3, '0')}`

function harness(...responses: unknown[]) {
  const calls: { url: string; method: string; body?: unknown }[] = []
  const transport: RestTransport = (url, init) => {
    calls.push({
      url: url.replace('https://api.capy.ai/api/v1', ''),
      method: init.method ?? 'GET',
      ...(init.body ? { body: JSON.parse(init.body as string) as unknown } : {}),
    })
    const response = responses.shift()

    if (response === undefined) return Promise.reject(new Error('Unexpected mocked request'))

    return Promise.resolve(response instanceof Response ? response : Response.json(response))
  }

  return { ...createRestAdapters(transport).capy, calls }
}

describe('Capy captain chat', () => {
  test('lists only live captains of the project, with the question that waits in text', async () => {
    const h = harness({
      items: [
        captain(),
        captain({ id: 'captain_2', projectId: 'project_other' }),
        captain({ id: 'captain_3', archived: true }),
        captain({ id: 'captain_4', ask: { kind: 'credits', text: 'Buy credits' }, needsYou: true }),
        // As the service sends it: null for what is not set, a preset face, no question.
        captain({
          id: 'captain_5',
          ask: null,
          needsYou: false,
          status: 'idle',
          avatar: { kind: 'preset', value: 'capy-avatar-2', background: '#AE69B1' },
          description: null,
          captain: null,
          dock: null,
        }),
        { id: 'broken' },
      ],
    })
    const list = await h.captains!(target, token)

    expect(list).toEqual([
      {
        id: C,
        name: 'Mexerica Powers',
        face: '🍊',
        status: 'waiting',
        needsYou: true,
        ask: 'Can I merge?',
      },
      { id: 'captain_4', name: 'Mexerica Powers', face: '🍊', status: 'waiting', needsYou: true },
      { id: 'captain_5', name: 'Mexerica Powers', status: 'idle', needsYou: false },
    ])
  })

  test('the conversation opens at its end in one request, in the real format, older on demand', async () => {
    const real = (id: string, source: string, text: string, authorName: string | null = null) => ({
      ...message(id, source, text),
      authorName,
      sender: null,
      attachments: null,
      editOf: null,
      clientKey: null,
      modelDefault: null,
    })
    const h = harness(captain({ ask: null, avatar: { kind: 'preset', value: 'p' } }), {
      items: [
        real('01M9TAWENH3V35VF48HS5BM217', 'user', 'Status?', 'Guilherme'),
        real('toolu_01', 'tool', 'read file'),
        real('01M9TAWENH3V35VF48HS5BM218', 'assistant', `All good ${token}`),
        real('01M9TAWENH3V35VF48HS5BM219', 'user', 'From an automation'),
      ],
      cursor: null,
      beforeCursor: cursor(1),
    })
    const page = await h.captainMessages!(target, token, C)

    expect(page.older).toBe(cursor(1))
    // Newer ones are read after the last event seen, as the service has no newer cursor here.
    expect(page.newer).toBe('01M9TAWENH3V35VF48HS5BM219')
    expect(page.partial).toBeUndefined()
    expect(page.messages.map((m) => [m.from, m.author, m.text.includes(token)])).toEqual([
      ['person', 'Guilherme', false],
      ['captain', undefined, false],
      ['person', undefined, false],
    ])
    // However many pages the conversation has, opening it asks for its last page only.
    expect(h.calls.map((c) => c.url)).toEqual([
      `/captains/${C}`,
      `/threads/${C}/messages?limit=100&before=7ZZZZZZZZZZZZZZZZZZZZZZZZZ`,
    ])
  })

  test('a service that will not open at the end is walked from the start, within a bound', async () => {
    const pages = Array.from({ length: 12 }, (_, i) => ({
      items: [message(`m${String(i)}`, 'assistant', `page ${String(i)}`)],
      cursor: cursor(i + 1),
      beforeCursor: i === 0 ? null : cursor(i),
    }))
    const h = harness(captain(), refused(), ...pages)
    const page = await h.captainMessages!(target, token, C)

    expect(page.partial).toBe(true)
    expect(page.messages.map((m) => m.text)).toEqual(['page 10'])
    expect(h.calls).toHaveLength(13)
    const short = harness(
      captain(),
      refused(),
      { items: [message('a', 'assistant', 'first')], cursor: cursor(1), beforeCursor: null },
      { items: [message('b', 'assistant', 'last')], cursor: null, beforeCursor: cursor(1) },
    )
    const done = await short.captainMessages!(target, token, C)

    expect(done.partial).toBeUndefined()
    expect(done.messages.map((m) => m.text)).toEqual(['last'])
    expect(done.newer).toBe(cursor(1))
    expect(short.calls.at(-1)?.url).toBe(`/threads/${C}/messages?limit=100&after=${cursor(1)}`)
  })

  test('a service that always hands a cursor back still shows the conversation, never an empty one', async () => {
    const h = harness(
      captain(),
      refused(),
      {
        items: [message('m1', 'user', 'Hi', 'Ana'), message('m2', 'assistant', 'Hello')],
        cursor: cursor(2),
        beforeCursor: null,
      },
      { items: [], cursor: cursor(2), beforeCursor: cursor(1) },
    )
    const page = await h.captainMessages!(target, token, C)

    expect(page.messages.map((m) => m.text)).toEqual(['Hi', 'Hello'])
    expect(page.partial).toBeUndefined()
    expect(page.newer).toBe(cursor(2))
    const spent: string[] = []
    const counted = harness(captain(), { items: [], cursor: null, beforeCursor: null })

    await counted.captainMessages!(target, token, C, { spend: () => spent.push('x') })
    expect(spent).toHaveLength(2)
  })

  test('older and newer pages follow the cursors given; the captain is checked once a minute', async () => {
    const h = harness(
      captain(),
      { items: [], cursor: cursor(5), beforeCursor: cursor(2) },
      { items: [], cursor: null, beforeCursor: null },
    )

    expect((await h.captainMessages!(target, token, C, { before: cursor(3) })).older).toBe(
      cursor(2),
    )
    expect((await h.captainMessages!(target, token, C, { after: cursor(4) })).newer).toBe(cursor(4))
    expect(h.calls.map((c) => c.url)).toEqual([
      `/captains/${C}`,
      `/threads/${C}/messages?limit=100&before=${cursor(3)}`,
      `/threads/${C}/messages?limit=100&after=${cursor(4)}`,
    ])
  })

  test('a captain of another project, archived, or an invented id is never read nor written', async () => {
    for (const other of [captain({ projectId: 'project_other' }), captain({ archived: true })]) {
      const h = harness(other)

      await expect(h.captainMessages!(target, token, C)).rejects.toThrow()
      await expect(h.captainSend!(target, token, C, 'hi', 'k'.repeat(16))).rejects.toThrow()
      expect(h.calls.every((c) => c.url === `/captains/${C}`)).toBe(true)
    }
    const h = harness()

    await expect(h.captainStop!(target, token, '../threads')).rejects.toThrow()
    expect(h.calls).toHaveLength(0)
  })

  test('sending steers with the person’s key for that message; stopping interrupts', async () => {
    const h = harness(captain(), { id: 'msg', deduped: true }, { id: 'x' })

    expect(await h.captainSend!(target, token, C, 'Go ahead', 'key-0123456789abcdef')).toEqual({
      deduped: true,
    })
    await h.captainStop!(target, token, C)
    expect(h.calls.filter((c) => c.method === 'POST')).toEqual([
      {
        url: `/threads/${C}/message`,
        method: 'POST',
        body: { text: 'Go ahead', clientKey: 'key-0123456789abcdef', delivery: 'steer' },
      },
      { url: `/threads/${C}/interrupt`, method: 'POST' },
    ])
  })
})
