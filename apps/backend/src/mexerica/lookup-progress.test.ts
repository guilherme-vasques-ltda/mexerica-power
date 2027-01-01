import { expect, test } from 'bun:test'
import { allowedReads } from './lookup-menu'

const result = (extra: Record<string, unknown> = {}) => ({
  ok: true,
  kind: 'search',
  results: [
    {
      scope: 'personal',
      memoryId: 'a',
      updatedAt: '2026-06-02',
      text: 'A sala fica no edifício central.',
      ...extra,
    },
  ],
})
const question = 'Já tenho a sala. Em que andar fica o auditório?'

function replay(q = question, values: unknown[] = [result(), result(), result()], prefix = '') {
  const tools = ['memory_get', 'personal_notes_find', 'wiki_read'].map((name) => ({
    type: 'function',
    function: {
      name: prefix + name,
      parameters: { properties: { query: {}, scope: {}, memoryId: {} } },
    },
  }))
  const messages: Record<string, unknown>[] = [{ role: 'user', content: q }]

  for (const [i, v] of values.entries()) {
    const fn = {
      name: prefix + 'memory_get',
      arguments: JSON.stringify({ query: 'sala ' + String(i), scope: 'personal' }),
    }
    const id = String(i)

    messages.push(
      { role: 'assistant', tool_calls: [{ id, type: 'function', function: fn }] },
      { role: 'tool', tool_call_id: id, content: JSON.stringify(v) },
    )
  }

  return { messages, tools, tool_choice: 'auto', parallel_tool_calls: true }
}
test('a single missing attribute can finish after two reformulations add no new evidence', () => {
  for (const prefix of ['', 'mcp__nuphos-tools__']) {
    const p = replay(question, [result(), result({ matchedBy: 'text' }), result()], prefix)
    const copy = structuredClone(p)

    expect(allowedReads(p)).toEqual({ ...p, tools: p.tools.slice(1) })
    expect(allowedReads({ ...p, tools: p.tools.slice(0, 1) })).toEqual({ messages: p.messages })
    expect(p).toEqual(copy)
  }
})
test('a new version, permission error, partial result or a new subject keeps the next read available', () => {
  for (const tail of [
    result({ updatedAt: '2026-06-03' }),
    result({ memoryId: 'b' }),
    result({ text: 'Outros dados' }),
    result({ stale: true }),
    result({ scope: 'team' }),
    { ...result(), teamExperience: [{}] },
    { ...result(), more: true },
    { ...result(), incomplete: true },
    { ...result(), results: Array.from({ length: 8 }, () => result().results[0]) },
    { error: true },
    'invalid',
  ]) {
    const p = replay(question, [result(), result(), tail])

    expect(allowedReads(p)).toBe(p)
  }
  for (const text of [
    'Compare os locais. Onde fica a sala?',
    'Quem aprova o projeto?',
    'Onde e quando?',
    'Qual a política?',
    'Qual andar? Qual a sala?',
  ]) {
    const p = replay(text)

    expect(allowedReads(p)).toBe(p)
  }
})
test('preserve a forced call, a mixed tool surface, a second user turn and an interrupted step', () => {
  const a = replay()
  const b = replay()

  b.messages.push({ role: 'user', content: question })
  const c = replay()

  c.messages.pop()
  const d = replay()

  d.tools[1]!.function.name = 'save_memory'
  const e = replay()

  e.messages[2]!.tool_call_id = 'unknown'
  const f = replay()

  f.messages[4]!.isError = true
  for (const input of [
    b,
    c,
    d,
    e,
    f,
    { ...a, tool_choice: 'required' },
    replay(question, [result(), result()]),
  ])
    expect(allowedReads(input)).toBe(input)
})
test('empty lists alone never count as finding a personal lead', () => {
  const empty = { ok: true, kind: 'search', results: [] }
  const p = replay(question, [empty, empty, empty, empty])

  expect(allowedReads(p)).toBe(p)
})

test('an explicit lead in Notes stays available and incomplete listings do not count as misses', () => {
  const p = replay('Consulte minhas notas. Onde fica o auditório?')

  expect(allowedReads(p).tools).toContain(p.tools[1])
  const last = p.messages[5]!

  last.tool_calls = [
    {
      type: 'function',
      id: '2',
      function: { name: 'personal_notes_find', arguments: '{"query":"sala"}' },
    },
  ]
  p.messages[6]!.content = JSON.stringify({ notes: [], incomplete: true })
  expect(allowedReads(p)).toBe(p)
  last.tool_calls = [
    {
      type: 'function',
      id: '2',
      function: { name: 'memory_get', arguments: '{"query":"sala","scope":"personal","limit":1}' },
    },
  ]
  p.messages[6]!.content = JSON.stringify(result())
  expect(allowedReads(p)).toBe(p)
})

test('finish only after checking both alternate records, never over a named source', () => {
  function across(text: string) {
    const p = replay(text)

    for (const [i, name, field] of [
      [1, 'personal_notes_find', 'notes'],
      [2, 'notebook_search', 'items'],
    ] as const) {
      p.messages[i * 2 + 1]!.tool_calls = [
        { type: 'function', id: String(i), function: { name, arguments: '{"query":"sala"}' } },
      ]
      p.messages[i * 2 + 2]!.content = JSON.stringify({ [field]: [] })
    }

    return p
  }
  const p = across(question)

  expect(allowedReads(p)).toEqual({ messages: p.messages })
  const c = across('Consulte as notas. Em que andar fica o auditório?')

  expect(allowedReads(c).tools).toEqual(c.tools.slice(1))
  c.messages[6]!.content = JSON.stringify({ items: [{ title: 'novo assunto' }] })
  expect(allowedReads(c)).toBe(c)
})
