import { describe, expect, spyOn, test } from 'bun:test'

import { prepareChatPayload } from './context-budget'

type Json = Record<string, unknown>
const BINARY_LINE = `${'aB0+'.repeat(16)}\r\n`
const MARKER = '\n[… trecho intermediário omitido pelo Mexerica …]\n'
const LARGE = 'ação 🍊 漢 '.repeat(8_000)
const ON = { enabled: true, hosted: false }
const user = (content = 'oi') => ({ role: 'user', content })
const call = (id: string, name = 'read') => ({
  id,
  type: 'function',
  function: { name, arguments: '{}' },
})
const result = (id: string, content: unknown, fields: Json = {}) => ({
  role: 'tool',
  tool_call_id: id,
  content,
  ...fields,
})
const assistant = (...tool_calls: Json[]) => ({ role: 'assistant', tool_calls, content: null })
const step = (id: string, content: unknown, name = 'read') => [
  assistant(call(id, name)),
  result(id, content),
]
const recent = [...step('b', LARGE), ...step('c', 'curto')]
const filler = user('pressão '.repeat(13_000))
const serialized = (value: unknown) => JSON.stringify(value)
const bytes = (value: unknown) => Buffer.byteLength(serialized(value))
const free = (length: number) => 'x '.repeat(Math.ceil(length / 2)).slice(0, length)
const withGain = (gain: number) => free(1_536 + 1_024 + Buffer.byteLength(MARKER) + 2 + gain)

function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child)
    Object.freeze(value)
  }

  return value
}

const payload = (messages: Json[]) => freeze({ model: 'route', max_tokens: 100, messages })
const old = (content: unknown, name = 'read') =>
  payload([filler, ...step('a', content, name), ...recent])
const prepare = <T extends ReturnType<typeof payload>>(input: T) => prepareChatPayload(input, ON)
const sentMessages = (input: ReturnType<typeof payload>) => prepare(input).payload.messages
const sentContent = (input: ReturnType<typeof payload>) => sentMessages(input)[2]?.content

function expectOriginal(input: ReturnType<typeof payload>, reason: string) {
  const output = prepare(input)

  expect(output.payload).toBe(input)
  expect(output.body).toBe(serialized(input))
  expect(output.stats).toMatchObject({ reason, saved_bytes: 0, changed_results: 0, batches: 0 })
}

function padded(input: ReturnType<typeof payload>, size: number) {
  const base = payload([user(''), ...input.messages])

  return payload([user(' '.repeat(size - bytes(base))), ...input.messages])
}

describe('L2 payload preparation', () => {
  test.each([3, 5])('counts %i large prints without pruning a short conversation', (count) => {
    const image = {
      type: 'image_url',
      image_url: { url: 'data:image/png;base64,' + 'A'.repeat(300_000) },
    }
    const input = payload([
      ...Array.from({ length: count }, () => ({ role: 'user', content: [image] })),
      ...step('a', withGain(18_000)),
      ...step('b', 'short'),
      ...step('c', 'short'),
    ])

    expectOriginal(input, 'below_threshold')
    expect(prepare(input).stats.before_bytes).toBe(bytes(input))
    const textHeavy = payload([filler, ...input.messages])
    const reduced = prepare(textHeavy)

    expect(reduced.stats.reason).toBe('pruned')
    expect(reduced.payload.messages.slice(1, 1 + count)).toEqual(input.messages.slice(0, count))
    expect(reduced.stats.saved_bytes).toBe(bytes(textHeavy) - bytes(reduced.payload))
  })

  test('counts typed opaque blocks by weight and does not reinterpret opaque text', () => {
    const data = 'A'.repeat(300_000)
    const part = { type: 'compaction', encrypted_content: data }
    const suffix = [...step('a', withGain(18_000)), ...step('b', 'short'), ...step('c', 'short')]

    expectOriginal(payload([{ role: 'assistant', content: [part] }, ...suffix]), 'below_threshold')
    expect(prepare(payload([user(data), ...suffix])).stats.reason).toBe('pruned')
  })

  test('small image payloads still add their fixed context weight', () => {
    const image = { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }
    const input = payload([
      user(free(60_000)),
      { role: 'user', content: Array.from({ length: 5 }, () => image) },
      ...step('a', withGain(18_000)),
      ...step('b', 'short'),
      ...step('c', 'short'),
    ])

    expect(bytes(input)).toBeLessThan(96 * 1_024)
    expect(prepare(input).stats.reason).toBe('pruned')
  })

  test.each([0, 1, 2, 3])('protects the last two complete steps with %i steps', (count) => {
    const input = payload([
      filler,
      ...['a', 'b', 'c'].slice(0, count).flatMap((id) => step(id, LARGE)),
    ])
    const output = prepare(input)

    expect(output.stats.steps).toBe(count)
    if (count < 3) {
      expectOriginal(input, 'protected')

      return
    }
    expect(output.payload.messages.slice(3)).toEqual(input.messages.slice(3))
    expect(output.stats).toMatchObject({ changed_results: 1, batches: 1, reason: 'pruned' })
    expect(output.stats.saved_bytes).toBe(bytes(input) - bytes(output.payload))
  })

  test('preserves order and identities with parallel calls, intervening roles and named results', () => {
    const input = freeze({
      ...payload([
        filler,
        assistant(call('a1', 'one'), call('a2', 'two')),
        result('a2', [{ type: 'text', text: LARGE }], { name: 'two' }),
        result('a1', LARGE),
        { role: 'assistant', content: 'ok' },
        { role: 'system', content: 'system' },
        user(),
        ...step('b', LARGE),
        { role: 'developer', content: 'developer' },
        assistant(call('c1'), call('c2'), call('c3')),
        result('c3', LARGE),
        result('c1', 'error', { isError: true }),
        result('c2', null),
      ]),
      tools: [{ type: 'function', function: { name: 'one' } }],
    })
    const { payload: out, body, stats } = prepare(input)

    expect(out).not.toBe(input)
    expect(out.messages).not.toBe(input.messages)
    expect(out.tools).toBe(input.tools)
    expect(out.messages).toHaveLength(input.messages.length)
    for (const [index, original] of input.messages.entries()) {
      if (index !== 2 && index !== 3) expect(out.messages[index]).toBe(original)
    }
    expect(out.messages[2]).toEqual(
      result('a2', [{ type: 'text', text: expect.stringContaining(MARKER) }], { name: 'two' }),
    )
    expect(out.messages[3]).toEqual(result('a1', expect.stringContaining(MARKER)))
    expect(JSON.parse(body)).toEqual(out)
    expect(stats).toMatchObject({
      steps: 3,
      changed_results: 2,
      batches: 1,
      before_bytes: bytes(input),
      after_bytes: Buffer.byteLength(body),
      saved_bytes: bytes(input) - Buffer.byteLength(body),
    })
  })

  test.each([
    ['orphan', [result('orphan', LARGE)]],
    ['missing result ID', [{ role: 'tool', content: LARGE }]],
    ['wrong pairing', [assistant(call('x')), result('y', LARGE)]],
    ['noncontiguous', [assistant(call('x')), user(), result('x', LARGE)]],
    ['wrong name', [assistant(call('x')), result('x', LARGE, { name: 'wrong' })]],
    ['non-string result name', [assistant(call('x')), result('x', LARGE, { name: null })]],
    ['duplicate result', [assistant(call('x')), result('x', LARGE), result('x', LARGE)]],
    ['duplicate call within step', [assistant(call('x'), call('x')), result('x', LARGE)]],
    ['duplicate call across steps', step('a', LARGE)],
    ['missing ID', [assistant({ ...call('x'), id: undefined }), result('x', LARGE)]],
    ['empty ID', step('', LARGE)],
    ['non-string ID', [assistant({ ...call('x'), id: 1 }), result('x', LARGE)]],
    ['empty name', step('x', LARGE, '')],
    [
      'non-string arguments',
      [assistant({ ...call('x'), function: { name: 'read', arguments: {} } }), result('x', LARGE)],
    ],
    ['custom call', [assistant({ ...call('x'), type: 'custom' }), result('x', LARGE)]],
    [
      'legacy assistant call',
      [{ role: 'assistant', function_call: { name: 'read', arguments: '{}' } }],
    ],
    ['legacy role', [{ role: 'function', name: 'read', content: LARGE }]],
    ['unknown role', [{ role: 'other', content: LARGE }]],
    ['Pi role', [{ role: 'toolResult', content: LARGE }]],
    ['Responses output', [{ type: 'function_call_output', call_id: 'x', output: LARGE }]],
    [
      'Gemini',
      [{ role: 'model', parts: [{ functionResponse: { name: 'read', response: LARGE } }] }],
    ],
    ['calls on wrong role', [{ ...assistant(call('x')), role: 'user' }]],
    ['empty calls', [assistant()]],
    ['malformed calls', [{ role: 'assistant', tool_calls: {} }]],
  ] as const)('preserves the whole history for %s', (_label, tail) => {
    expectOriginal(payload([...old(LARGE).messages, ...tail]), 'ambiguous_history')
  })

  test('ignores tool-looking content inside user messages', () => {
    const external = {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'foreign', content: LARGE }],
    }
    const input = payload([...old(LARGE).messages, external])

    expect(sentContent(input)).toContain(MARKER)
    expect(sentMessages(input).at(-1)).toBe(external)
  })

  test.each([
    ['at end of conversation', [assistant(call('stopped'))]],
    ['followed by user', [assistant(call('stopped')), user('para por aqui')]],
    ['followed by assistant', [assistant(call('stopped')), { role: 'assistant', content: 'ok' }]],
    ['partial results at end', [assistant(call('p1'), call('p2')), result('p1', LARGE)]],
    [
      'partial results followed by user',
      [assistant(call('p1'), call('p2')), result('p1', LARGE), user('para por aqui')],
    ],
  ] as const)(
    'skips a stopped tool turn (%s) and still prunes older complete steps',
    (_label, tail) => {
      const base = old(LARGE).messages
      const input = payload([...base, ...tail])
      const output = prepare(input)

      expect(output.stats).toMatchObject({
        reason: 'pruned',
        steps: 3,
        changed_results: 1,
        batches: 1,
      })
      expect(output.payload.messages[2]?.content).toContain(MARKER)
      expect(output.payload.messages.slice(base.length)).toEqual([...tail])
      for (let i = base.length; i < input.messages.length; i++) {
        expect(output.payload.messages[i]).toBe(input.messages[i])
      }
    },
  )

  test('skips a stopped tool turn in the middle and protects the last two complete steps', () => {
    const stopped = assistant(call('stopped-mid'))
    const resume = user('continua com outra coisa')
    const input = payload([filler, ...step('a', LARGE), stopped, resume, ...recent])
    const output = prepare(input)

    expect(output.stats).toMatchObject({
      reason: 'pruned',
      steps: 3,
      changed_results: 1,
      batches: 1,
    })
    expect(output.payload.messages[2]?.content).toContain(MARKER)
    expect(output.payload.messages[3]).toBe(stopped)
    expect(output.payload.messages[4]).toBe(resume)
    expect(output.payload.messages.slice(5)).toEqual(input.messages.slice(5))
  })

  test('does not count stopped turns toward the protected step window', () => {
    const input = payload([
      filler,
      ...step('a', LARGE),
      ...step('b', LARGE),
      assistant(call('stopped')),
      user('para'),
    ])
    const output = prepare(input)

    expect(output.payload).toBe(input)
    expect(output.stats).toMatchObject({ reason: 'protected', steps: 2, saved_bytes: 0 })
  })

  test.each([
    ['reusing earlier ID in stopped turn', [assistant(call('a')), user('stop')]],
    [
      'reusing stopped ID in later step',
      [assistant(call('dup')), user('stop'), ...step('dup', 'ok')],
    ],
    ['duplicate ID inside stopped turn', [assistant(call('dup'), call('dup')), user('stop')]],
    [
      'partial stopped turn followed by wrong tool result',
      [assistant(call('p1'), call('p2')), result('p1', 'ok'), result('other', 'bad')],
    ],
    [
      'partial stopped turn followed by late noncontiguous result',
      [assistant(call('p1'), call('p2')), result('p1', 'ok'), user('stop'), result('p2', 'late')],
    ],
    [
      'stopped turn followed by unknown role',
      [assistant(call('stopped')), { role: 'other', content: 'x' }],
    ],
  ] as const)('still rejects %s as ambiguous_history', (_label, tail) => {
    expectOriginal(payload([...old(LARGE).messages, ...tail]), 'ambiguous_history')
  })

  test('keeps cache prefix bytes stable when history grows past a stopped or completing turn', () => {
    const base = [
      filler,
      ...step('A', withGain(10 * 1_024)),
      ...step('B', withGain(7 * 1_024)),
      ...step('C', withGain(2 * 1_024)),
      ...step('D', 'oi'),
    ]
    const withPending = payload([...base, assistant(call('E'))])
    const afterUserStop = payload([...withPending.messages, user('para')])
    const afterToolResult = payload([...withPending.messages, result('E', 'oi')])

    const pendingOut = sentMessages(withPending).map(serialized)
    const stoppedOut = sentMessages(afterUserStop).map(serialized)
    const completedOut = sentMessages(afterToolResult).map(serialized)

    expect(prepare(withPending).stats).toMatchObject({ reason: 'pruned', steps: 4, batches: 1 })
    expect(stoppedOut.slice(0, pendingOut.length)).toEqual(pendingOut)
    expect(completedOut.slice(0, pendingOut.length)).toEqual(pendingOut)
  })

  test.each([-1, 0, 1])('uses original UTF-8 bytes at the 96 KiB boundary (%i)', (delta) => {
    const size = 96 * 1_024 + delta
    const input = padded(
      payload([...step('a', '🍊 '.repeat(4_000)), ...step('b', ''), ...step('c', '')]),
      size,
    )

    expect(bytes(input)).toBe(size)
    if (delta < 0) expectOriginal(input, 'below_threshold')
    else expect(prepare(input).stats.reason).toBe('pruned')
  })

  test.each([-1, 0, 1])('enforces the 8,192-message boundary (%i)', (delta) => {
    const input = old(LARGE)
    const padding = Array.from({ length: 8_192 + delta - input.messages.length }, () => user())
    const long = payload([...padding, ...input.messages])

    if (delta > 0) expectOriginal(long, 'analysis_limit')
    else expect(prepare(long).stats.reason).toBe('pruned')
  })

  test.each([-1, 0, 1])('enforces the 2,048-call boundary (%i)', (delta) => {
    const ids = Array.from({ length: 2_045 + delta }, (_, index) => `parallel-${String(index)}`)
    const input = payload([
      ...old(LARGE).messages,
      assistant(...ids.map((id) => call(id))),
      ...ids.map((id) => result(id, '')),
    ])

    if (delta > 0) expectOriginal(input, 'analysis_limit')
    else expect(prepare(input).stats.reason).toBe('pruned')
  })

  test.each([
    { enabled: false, hosted: false },
    { enabled: true, hosted: true },
  ])('bypasses analysis and serializes once with %j', (policy) => {
    const input = old(LARGE)
    const original = serialized(input)
    const stringify = spyOn(JSON, 'stringify')
    let output: ReturnType<typeof prepare>
    let count: number

    try {
      output = prepareChatPayload(input, policy)
      count = stringify.mock.calls.length
    } finally {
      stringify.mockRestore()
    }
    expect(count).toBe(1)
    expect(output.payload).toBe(input)
    expect(output.body).toBe(original)
    expect(output.stats).toMatchObject({
      mode: policy.hosted ? 'hosted' : 'disabled',
      steps: 0,
      saved_bytes: 0,
    })
  })
})

describe('L2 text and canonical channel_read content', () => {
  const eligibility = (content: unknown, fields: Json = {}, name = 'read') =>
    payload([
      filler,
      assistant(call('a', name), call('eligible')),
      result('a', content, fields),
      result('eligible', LARGE),
      ...recent,
    ])

  test.each([
    ['empty', ''],
    ['null', null],
    ['absent', undefined],
    [
      'multipart',
      [
        { type: 'text', text: LARGE },
        { type: 'text', text: LARGE },
      ],
    ],
    ['invalid part text', [{ type: 'text', text: 123 }]],
    ['part metadata', [{ type: 'text', text: LARGE, cache_control: { type: 'ephemeral' } }]],
    ['part attachment', [{ type: 'text', text: LARGE, attachment: 'keep' }]],
    ['marker', `${LARGE}${MARKER}`],
    ['isolated high surrogate', `${LARGE}\ud800`],
    ['isolated low surrogate', `${LARGE}\udfff`],
    ['NUL', `${LARGE}\0`],
    ['data URI', `${LARGE} data:image/png;base64,abc`],
    ['MIME', `Content-Type: text/plain\r\n\r\n${LARGE}`],
    ['MIME type', `application/octet-stream\n${LARGE}`],
    ['PEM', `${LARGE}\n-----BEGIN PRIVATE KEY-----`],
    ['base64', `${LARGE} ${'aB0+'.repeat(64)}`],
    ['base64url', `${LARGE} ${'-_09'.repeat(64)}`],
    ['wrapped base64', `${LARGE}\r\n${BINARY_LINE.repeat(4)}`],
    ['JSON string', JSON.stringify(LARGE)],
    ['JSON object', JSON.stringify({ text: LARGE })],
    ['JSON array', JSON.stringify([LARGE])],
    ['JSON digit', `1${LARGE}`],
    ['numeric sign', `-${LARGE}`],
    ['JSON literal', `null\n${LARGE}`],
    ['incomplete JSON', `{\n${LARGE}`],
    ['JSONL after a header', `heading\n {"key":1}\n${LARGE}`],
    ['backtick fence', `heading\r\n  \x60\x60\x60js\n${LARGE}`],
    ['tilde fence', `~~~txt\n${LARGE}`],
  ])('skips %s and still changes an eligible sibling', (_label, content) => {
    const input = eligibility(content)
    const output = sentMessages(input)

    expect(output[2]).toBe(input.messages[2])
    expect(output[3]?.content).toContain(MARKER)
  })

  test.each([
    'error',
    'is_error',
    'isError',
    'cache_control',
    'signature',
    'attachments',
    'metadata',
  ])('keeps content with %s', (field) => {
    const input = eligibility(LARGE, { [field]: true })

    expect(sentMessages(input)[2]).toBe(input.messages[2])
  })

  test.each([-1, 0, 1])('enforces the 4,096-byte text boundary (%i)', (delta) => {
    const input = eligibility(free(4_096 + delta))
    const output = sentMessages(input)

    if (delta > 0) expect(output[2]?.content).toContain(MARKER)
    else expect(output[2]).toBe(input.messages[2])
  })

  test.each([
    ['emoji', '🍊', 4],
    ['accent', 'é', 2],
    ['CJK', '漢', 3],
    ['CRLF', '\r\n', 2],
  ] as const)('does not split %s at either cut', (_label, unit, width) => {
    const prefix = 'x '.repeat(768).slice(0, 1_537 - width)
    const suffix = ' y'.repeat(512).slice(width - 1)
    const content = `${prefix}${unit}${LARGE}${unit}${suffix}`
    const input = old(content)

    expect(sentContent(input)).toBe(`${prefix}${MARKER}${suffix}`)
  })

  test.each([false, true])(
    'uses two full serializations and falls back on a size mismatch (%j)',
    (mismatch) => {
      const input = old(LARGE)
      const original = serialized(input)
      const stringify = JSON.stringify
      let full = 0
      const spy = spyOn(JSON, 'stringify').mockImplementation((value: unknown) => {
        const output = stringify(value)

        if (!value || typeof value !== 'object' || !('max_tokens' in value)) return output
        full++

        return full === 2 && mismatch ? `${output} ` : output
      })
      let output: ReturnType<typeof prepare>

      try {
        output = prepare(input)
      } finally {
        spy.mockRestore()
      }
      expect(full).toBe(2)
      if (mismatch) {
        expect(output.payload).toBe(input)
        expect(output.body).toBe(original)
        expect(output.stats).toMatchObject({ reason: 'byte_mismatch', saved_bytes: 0 })
      } else {
        expect(output.stats.reason).toBe('pruned')
      }
    },
  )

  test('measures escaped quotes and backslashes in the serialized content exactly', () => {
    const input = old(`prefix ${'"\\ é '.repeat(10_000)} end`)
    const { body, payload: output, stats } = prepare(input)

    expect(stats.saved_bytes).toBe(
      bytes(input.messages[2]?.content) - bytes(output.messages[2]?.content),
    )
    expect(stats.saved_bytes).toBe(bytes(input) - Buffer.byteLength(body))
    expect(JSON.parse(body)).toEqual(output)
  })

  const channelRead = (messages: unknown[]) => JSON.stringify({ messages }, null, 2)

  test('keeps canonical channel_read in an array of parts', () => {
    const content = [{ type: 'text', text: channelRead([{ index: 1, text: LARGE }]) }]
    const input = eligibility(content, {}, 'channel_read')

    expect(sentMessages(input)[2]).toBe(input.messages[2])
    expect(sentMessages(input)[3]?.content).toContain(MARKER)
  })

  test('preserves both JSON levels, indices, cardinality, order and each text endpoint', () => {
    const short = { index: -1, text: 'curto' }
    const medium = { index: 8, text: free(4_096) }
    const input = old(
      channelRead([
        { index: 7, text: `start ${LARGE} end` },
        short,
        medium,
        { index: 7, text: LARGE },
      ]),
      'channel_read',
    )
    const { payload: output, body } = prepare(input)
    const outer = JSON.parse(body) as typeof input
    const inner = JSON.parse(outer.messages[2]?.content as string) as {
      messages: { index: number; text: string }[]
    }

    expect(outer).toEqual(output)
    expect(inner.messages).toEqual([
      { index: 7, text: expect.stringContaining(MARKER) },
      short,
      medium,
      { index: 7, text: expect.stringContaining(MARKER) },
    ])
    expect(inner.messages[0]?.text).toStartWith('start ')
    expect(inner.messages[0]?.text).toEndWith(' end')
    expect(outer.messages[2]?.content).toBe(channelRead(inner.messages))
    expect(prepare(output).payload).toBe(output)
  })

  test.each(['10 reais', '- item', '[link](https://example.com)', '```text\nitem\n```'])(
    'shortens the long channel_read leaf beside %j',
    (text) => {
      const sibling = { index: 2, text }
      const input = old(channelRead([{ index: 1, text: LARGE }, sibling]), 'channel_read')
      const { payload: output, stats } = prepare(input)
      const inner = JSON.parse(output.messages[2]?.content as string) as { messages: unknown[] }

      expect(stats).toMatchObject({ reason: 'pruned', changed_results: 1 })
      expect(inner.messages).toEqual([{ index: 1, text: expect.stringContaining(MARKER) }, sibling])
    },
  )

  test.each(['{"a":1}', '["x"]', '  {"a":1}', '\n["x"]'])(
    'keeps the entire channel_read result beside JSON %j',
    (text) => {
      const input = old(
        channelRead([
          { index: 1, text: LARGE },
          { index: 2, text },
        ]),
        'channel_read',
      )

      expectOriginal(input, 'no_batch')
    },
  )

  test.each([
    ['noncanonical formatting', JSON.stringify({ messages: [{ index: 1, text: LARGE }] })],
    [
      'another root key',
      JSON.stringify({ messages: [{ index: 1, text: LARGE }], extra: true }, null, 2),
    ],
    [
      'duplicate key',
      channelRead([{ index: 1, text: LARGE }]).replace(
        '"index": 1,',
        '"index": 2,\n      "index": 1,',
      ),
    ],
    ['unsafe integer', channelRead([{ index: Number.MAX_SAFE_INTEGER + 1, text: LARGE }])],
    [
      'noncanonical number',
      channelRead([{ index: 1, text: LARGE }]).replace('"index": 1,', '"index": 1.0,'),
    ],
    ['extra row metadata', channelRead([{ index: 1, text: LARGE, extra: true }])],
    ['empty rows', channelRead([])],
    [
      'too many rows',
      channelRead(
        Array.from({ length: 21 }, (_, index) => ({ index, text: LARGE.slice(0, 5_000) })),
      ),
    ],
    ['wrong text type', channelRead([{ index: 1, text: 42 }])],
    [
      'binary leaf',
      channelRead([
        { index: 1, text: LARGE },
        { index: 2, text: 'data:image/png;base64,abc' },
      ]),
    ],
    [
      'marked leaf',
      channelRead([
        { index: 1, text: LARGE },
        { index: 2, text: MARKER },
      ]),
    ],
    [
      'structured leaf',
      channelRead([
        { index: 1, text: LARGE },
        { index: 2, text: '{}' },
      ]),
    ],
    ['deep structure', `[${'['.repeat(10_000)}0${']'.repeat(10_000)}]`],
    ['non-JSON channel result', LARGE],
  ])('keeps channel_read with %s', (_label, content) => {
    const input = eligibility(content, {}, 'channel_read')

    expect(sentMessages(input)[2]).toBe(input.messages[2])
  })

  test.each([-1, 0, 1])('enforces the 1 MiB channel JSON limit (%i)', (delta) => {
    const overhead = Buffer.byteLength(channelRead([{ index: 1, text: '' }]))
    const content = channelRead([{ index: 1, text: free(1_024 * 1_024 + delta - overhead) }])
    const input = eligibility(content, {}, 'channel_read')

    if (delta > 0) expect(sentMessages(input)[2]).toBe(input.messages[2])
    else expect(sentMessages(input)[2]?.content).toContain(MARKER.trim())
  })
})

describe('L2 cache prefix and lots', () => {
  test.each([-1, 0, 1])('closes a batch at the 16 KiB boundary (%i)', (delta) => {
    const input = old(withGain(16 * 1_024 + delta))

    if (delta < 0) expectOriginal(input, 'no_batch')
    else expect(prepare(input).stats.saved_bytes).toBe(16 * 1_024 + delta)
  })

  test('grows append-only history in batches, preserving every prior message byte until the next eligible cut', () => {
    const prefix = [
      ...step('A', withGain(10 * 1_024)),
      ...step('B', withGain(7 * 1_024)),
      ...step('C', withGain(2 * 1_024)),
    ]
    const abc = padded(payload(prefix), 96 * 1_024 - 1)
    const abcd = payload([...abc.messages, ...step('D', 'oi')])
    const abcde = payload([...abcd.messages, ...step('E', 'oi')])
    const compacted = payload([filler, ...abcde.messages.slice(3)])

    expectOriginal(abc, 'below_threshold')
    expectOriginal(payload([filler, ...prefix]), 'no_batch')
    const first = sentMessages(abcd).map(serialized)
    const raw = abcd.messages.map(serialized)

    expect(first.flatMap((message, index) => (message === raw[index] ? [] : [index]))).toEqual([
      2, 4,
    ])
    expect(prepare(abcd).stats).toMatchObject({ batches: 1, saved_bytes: 17 * 1_024 })
    expect(prepare(abcd).stats.after_bytes).toBeLessThan(96 * 1_024)
    expect(sentMessages(abcde).slice(0, first.length).map(serialized)).toEqual(first)
    expect(prepare(abcde).body).toBe(prepare(abcde).body)
    expectOriginal(compacted, 'no_batch')
  })

  test('finishes every closed batch including all results of its last step', () => {
    const input = payload([
      filler,
      ...step('a', withGain(10_000)),
      assistant(call('b1'), call('b2'), call('b3')),
      result('b1', withGain(8_000)),
      result('b2', withGain(8_000)),
      result('b3', withGain(8_000)),
      ...step('d', withGain(18_000)),
      ...step('e', withGain(4_000)),
      ...step('f', ''),
      ...step('g', ''),
    ])
    const output = prepare(input)

    expect(output.stats).toMatchObject({ batches: 2, changed_results: 5, saved_bytes: 52_000 })
    expect(output.payload.messages[10]).toBe(input.messages[10])
    expect(prepare(output.payload).body).toBe(output.body)
  })

  test.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'preserves identities and exact savings for deterministic combination %i',
    (seed) => {
      const input = payload([
        filler,
        ...Array.from({ length: 14 }, (_, index) => index).flatMap((index) =>
          step(`id-${String(index)}`, withGain((seed * (index + 2) * 991) % 30_000)),
        ),
      ])
      const output = prepare(input)

      expect(output.stats.reason).toBe('pruned')
      expect(output.stats.saved_bytes).toBe(bytes(input) - Buffer.byteLength(output.body))
      expect(prepare(output.payload).body).toBe(output.body)
      expect(output.payload.messages.slice(-4)).toEqual(input.messages.slice(-4))
      for (let index = 1; index < input.messages.length; index += 2) {
        expect(output.payload.messages[index]).toBe(input.messages[index])
      }
    },
  )
})
