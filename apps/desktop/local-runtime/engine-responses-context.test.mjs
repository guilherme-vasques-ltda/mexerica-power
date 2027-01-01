import assert from 'node:assert/strict'
import test from 'node:test'

import { responsesContext } from './mexerica/engine/responses-context.mjs'
import { responseUsage, responsesUsage } from './mexerica/engine/responses-usage.mjs'

const system = { role: 'developer', content: 'Use only the authorized tools.' }
const user = (content) => ({ role: 'user', content })
const assistant = (content) => ({ role: 'assistant', content, phase: 'final_answer' })
const tools = [{ type: 'function', name: 'demo', parameters: { type: 'object' } }]
const model = 'gpt-6.3-astra'
const key = 'fixture-cache-key'
const compact = { type: 'compaction', id: 'cmp_demo', encrypted_content: 'opaque-demo' }
const create = (options) => responsesContext({ window: 8000, output: 1000, key, ...options })
const payload = (input, extra) => ({ model, input, tools, stream: true, ...extra })
const completed = (output) => ({
  type: 'response.completed',
  response: { status: 'completed', output },
})
const decision = 'Use the violet cover; keep the title.'
const image = [{ type: 'input_image', image_url: 'data:image/png;base64,Zml4dHVyZQ==' }]
const imageLabel = (number) => ({ type: 'input_text', text: `Image ${number}.` })
const call = { type: 'function_call', id: 'fc_demo', call_id: 'call_demo', name: 'demo' }
const result = {
  type: 'function_call_output',
  call_id: 'call_demo',
  output: 'Previous draft: '.repeat(450),
}

test('long conversation replays an opaque checkpoint and keeps current instructions and suffix', async () => {
  const calls = []
  const count = async (body) => {
    calls.push(body)
    return { object: 'response.input_tokens', input_tokens: 6200 }
  }
  const raw = [system, user(decision), call, result, assistant('Agreed.'), user(image)]
  const context = create({ count })
  const options = { include: ['reasoning.encrypted_content'], parallel_tool_calls: false }
  const initial = await context.prepare(payload(raw, options))
  assert.deepEqual(calls, [])
  assert.deepEqual(initial.input, [...raw.slice(0, 5), user([imageLabel(1), ...image])])
  assert.ok(initial.context_management[0].compact_threshold < 7000)
  assert.equal(initial.max_output_tokens, 1000)
  assert.equal(initial.store, false)
  assert.equal(initial.prompt_cache_key, key)
  assert.ok(initial.include.includes('reasoning.encrypted_content'))
  context.observe(completed([compact, assistant('Cover selected.')]))

  const resumed = create({ checkpoint: context.checkpoint(), count })
  const question = { type: 'input_text', text: 'What was decided?' }
  const suffix = [assistant('Cover selected.'), user([question, ...image])]
  const next = await resumed.prepare(payload([...raw, ...suffix], options))
  assert.deepEqual(next.input, [
    system,
    compact,
    suffix[0],
    user([question, imageLabel(2), ...image]),
  ])
  assert.equal(next.prompt_cache_key, key)
  assert.equal(calls.length, 0)
  assert.equal(raw[1].content, decision)
  assert.deepEqual(raw[5].content, image)
})

test('checkpoint transport keeps the full source input and never reuses it after source or scope changes', async () => {
  const formerDecision = user('Use the gray cover.')
  const currentDecision = user(decision)
  const restriction = user('Do not share the draft outside the team.')
  const evidence = {
    ...result,
    output: JSON.stringify({ claim: decision, document: 'cover-notes.txt', page: 7 }),
  }
  const facts = [system, formerDecision, currentDecision, restriction]
  const acknowledgement = assistant('Noted.')
  const raw = [...facts, call, evidence, acknowledgement]
  const unchanged = structuredClone(raw)
  const suffix = user('What applies now, and what supports it?')
  const context = create()
  const initial = await context.prepare(payload(raw))

  assert.deepEqual(initial.input, unchanged)
  assert.ok(initial.context_management)
  context.observe(completed([compact]))
  const checkpoint = context.checkpoint()

  assert.ok(checkpoint)
  const next = await create({ checkpoint }).prepare(payload([...raw, suffix]))

  assert.deepEqual(next.input, [system, compact, suffix])
  assert.deepEqual(raw, unchanged)

  const corrected = {
    ...evidence,
    output: JSON.stringify({ claim: decision, document: 'final-notes.txt', page: 11 }),
  }
  const withoutSource = [...facts, acknowledgement, suffix]

  for (const [overrides, body] of [
    [{}, payload(withoutSource)],
    [{}, payload([...facts, call, corrected, acknowledgement, suffix])],
    [{ key: 'revoked-source-scope' }, payload(withoutSource, { tools: [] })],
  ]) {
    const request = await create({ checkpoint, ...overrides }).prepare(body)

    assert.deepEqual(request.input, body.input)
    assert.ok(!request.input.some((item) => item.type === 'compaction'))
  }
})

test('a local fixture recovers a decision after compaction and measures cache reuse before it', async (t) => {
  const prefix = [system, user(decision), call, result, assistant('Agreed.')]
  const original = [...prefix, user(image)]
  const byCacheKey = new Map()
  const hidden = new Map()
  const preexisting = (input) => input.filter((item) => item.role === 'user').at(0)?.content
  const serve = ({ input, prompt_cache_key }, compactNow) => {
    const remembered = input.find((item) => item.type === 'compaction')
    const answer = remembered ? hidden.get(remembered.encrypted_content) : preexisting(input)
    const renderedPrefix = JSON.stringify(input.slice(0, prefix.length))
    const cached = byCacheKey.get(prompt_cache_key) === renderedPrefix ? 4096 : 0

    byCacheKey.set(prompt_cache_key, renderedPrefix)
    if (compactNow) hidden.set(compact.encrypted_content, answer)

    return {
      type: 'response.completed',
      response: {
        status: 'completed',
        output: [...(compactNow ? [compact] : []), assistant(answer)],
        usage: {
          input_tokens: remembered ? 620 : 6200,
          output_tokens: 20,
          input_tokens_details: { cached_tokens: cached },
        },
      },
    }
  }
  const context = create()
  const first = await context.prepare(payload([...prefix, user('Review the draft.')]))
  const cold = serve(first, false)
  context.observe(cold)
  const second = await context.prepare(payload(original))
  const warm = serve(second, true)
  context.observe(warm)
  const followup = [...original, assistant(decision), user('What did we decide?')]
  const smaller = await context.prepare(payload(followup))
  const compacted = serve(smaller, false)
  const separate = await create({
    key: 'separate-account',
    checkpoint: context.checkpoint(),
  }).prepare(payload([system, user('Use a different cover.')]))

  assert.equal(cold.response.usage.input_tokens_details.cached_tokens, 0)
  assert.equal(warm.response.usage.input_tokens_details.cached_tokens, 4096)
  assert.equal(compacted.response.output[0].content, decision)
  const other = serve(separate, false)
  assert.equal(other.response.output[0].content, 'Use a different cover.')
  assert.equal(other.response.usage.input_tokens_details.cached_tokens, 0)
  assert.notEqual(separate.prompt_cache_key, second.prompt_cache_key)
  assert.ok(!JSON.stringify(separate).includes(decision))
  t.diagnostic(
    `fixture only: ${warm.response.usage.input_tokens} → ${compacted.response.usage.input_tokens} tokens; ` +
      `${warm.response.usage.input_tokens_details.cached_tokens} reused on the unchanged prefix`,
  )
})

test('does not reuse a checkpoint for a changed prefix, model, tools or cache scope', async () => {
  const raw = [system, user(decision), assistant('Agreed.'), user('Continue.')]
  const context = create()
  await context.prepare(payload(raw))
  context.observe(completed([compact]))
  const checkpoint = context.checkpoint()
  assert.ok(checkpoint)
  for (const [overrides, body] of [
    [{ key: 'another-authorized-scope' }, payload(raw)],
    [{}, payload(raw, { model: 'gpt-6.2-sol' })],
    [{}, payload(raw, { tools: [] })],
    [{}, payload([{ ...system, content: 'Different instructions.' }, ...raw.slice(1)])],
    [{}, payload([system, user('Other decision'), ...raw.slice(2)])],
  ]) {
    const request = await create({ ...overrides, checkpoint }).prepare(body)
    assert.deepEqual(request.input, body.input)
  }
})

test('only a well-formed completed event can commit a checkpoint', async () => {
  const raw = [system, user(decision), assistant('Agreed.'), user('Continue.')]
  for (const event of [
    { type: 'response.output_item.done', item: compact },
    { type: 'response.incomplete', response: { status: 'incomplete', output: [compact] } },
    { type: 'response.completed', response: { status: 'failed', output: [compact] } },
    completed([{ ...compact, encrypted_content: null }]),
    completed([assistant('Output before the checkpoint.'), compact]),
  ]) {
    const context = create()
    await context.prepare(payload(raw))
    context.observe(event)
    assert.equal(context.checkpoint(), undefined)
  }
})

test('does not add compaction to an unresolved tool call or an unsupported model', async () => {
  const raw = [system, user(decision), call]
  const pending = await create().prepare(payload(raw))
  assert.equal(pending.context_management, undefined)
  const unsupported = await create().prepare(
    payload([...raw, result, assistant('Agreed.'), user('Continue.')], { model: 'unknown' }),
  )
  assert.equal(unsupported.context_management, undefined)
})

test('a denied count is not retried and oversized requests without compaction are stopped', async () => {
  const oversized = [system, user('long text '.repeat(2800))]
  let calls = 0
  const denied = new Error('403')
  await assert.rejects(
    create({
      count: async () => {
        calls++
        throw denied
      },
    }).prepare(payload(oversized)),
    denied,
  )
  assert.equal(calls, 1)
  await assert.rejects(create().prepare(payload(oversized)), /context budget/)
})

test('usage keeps missing cache fields distinct from reported zero and never retains content', () => {
  const start = 100
  const finished = responseUsage(
    {
      status: 'completed',
      usage: {
        input_tokens: 6200,
        input_tokens_details: { cached_tokens: 4096 },
        output_tokens: 42,
        total_tokens: 6242,
      },
      output: [assistant(decision)],
    },
    start,
    120,
    150,
  )
  assert.deepEqual(finished, {
    outcome: 'completed',
    durationMs: 50,
    firstTextMs: 20,
    inputTokens: 6200,
    outputTokens: 42,
    totalTokens: 6242,
    cacheReadTokens: 4096,
    cacheWriteTokens: null,
    reasoningTokens: null,
  })
  const second = responseUsage(
    { status: 'incomplete', usage: { input_tokens_details: { cached_tokens: 0 } } },
    start,
    undefined,
    155,
  )
  assert.equal(second.cacheReadTokens, 0)
  assert.equal(second.inputTokens, null)
  assert.equal(second.firstTextMs, null)
  assert.equal(second.outcome, 'incomplete')
})

test('counts files but never counts video, and rechecks cancellation after exact counting', async () => {
  const stop = new AbortController()
  let calls = 0
  const context = create({
    count: async () => {
      calls++
      stop.abort()
      return { object: 'response.input_tokens', input_tokens: 10 }
    },
  })
  const file = { type: 'input_file', file_data: 'fixture' }

  await assert.rejects(context.prepare(payload([system, user([file])]), stop.signal), {
    name: 'AbortError',
  })
  await context.prepare(payload([system, user([{ type: 'input_video', video_url: 'demo' }])]))
  assert.equal(calls, 1)
})

test('large images and encrypted checkpoints count by block, not base64 length', async () => {
  const large = 'A'.repeat(2 * 1024 * 1024)
  const print = { type: 'input_image', image_url: `data:image/png;base64,${large}` }
  const fixture = (count) =>
    payload([system, user(Array.from({ length: count }, () => print))], { model: 'no-compaction' })
  const count = () => assert.fail('binary context must not be sent for a count')
  const context = create({ count, window: 9_200 })
  assert.deepEqual(
    (await context.prepare(fixture(5))).input[1].content,
    [1, 2, 3, 4, 5].flatMap((number) => [imageLabel(number), print]),
  )
  await assert.rejects(context.prepare(fixture(6)), /context budget/)

  const opaque = payload([system, { ...compact, encrypted_content: large }], {
    model: 'no-compaction',
  })
  assert.equal((await context.prepare(opaque)).input, opaque.input)
  await assert.rejects(create({ count }).prepare(opaque), /context budget/)
})

test('the image byte ceiling keeps recent prints without mutating any originals', async () => {
  const prints = [1, 2, 3, 4, 5].map((id) =>
    Object.freeze({
      type: 'input_image',
      image_url: `data:image/png;base64,${`${id}AAA`.repeat(2 ** 21)}`,
    }),
  )
  const input = Object.freeze(prints.map((print) => Object.freeze(user(Object.freeze([print])))))
  const projected = await create({ window: 12000 }).prepare(payload(input))
  for (const [index, { content }] of projected.input.entries()) {
    if (index < 3) {
      assert.deepEqual(content, [
        {
          type: 'input_text',
          text: `Image ${index + 1}. Image kept in the conversation; omitted from this request to fit the image limit.`,
        },
      ])
    } else {
      assert.deepEqual(content, [imageLabel(index + 1), prints[index]])
    }
  }
  assert.deepEqual(
    input.map(({ content }) => content[0]),
    prints,
  )
})

test('projection for a text-only model does not promote a checkpoint or replace the transcript', async () => {
  const raw = [system, user(image), assistant('Noted.'), user('Continue.')]
  const context = create({ supportsImages: false })
  const {
    input: [, sent],
  } = await context.prepare(payload(raw))

  assert.equal(sent.content[0].type, 'input_text')
  assert.match(sent.content[0].text, /^Image 1\. Image kept in the conversation/u)
  assert.deepEqual(raw[1].content, image)
  context.observe(completed([compact]))
  assert.equal(context.checkpoint(), undefined)
  assert.deepEqual((await create({ supportsImages: true }).prepare(payload(raw))).input, [
    system,
    user([imageLabel(1), ...image]),
    ...raw.slice(2),
  ])
})

test('image recovery will not prepare a second request with other media', async () => {
  for (const medium of ['input_file', 'input_audio', 'input_video', 'item_reference']) {
    const raw = payload([system, user([...image, { type: medium }])])
    const context = create()

    await context.prepare(raw)
    assert.equal(await context.retryWithoutImages(), undefined)
  }
})

test('tracks each provider operation, including an interruption after a metered tool call', () => {
  let time = 10
  const usage = responsesUsage(() => time)

  usage.start()
  time += 8
  usage.observe({ type: 'response.output_text.delta', delta: 'fixture' })
  time += 10
  usage.observe({
    type: 'response.completed',
    response: { status: 'completed', usage: { input_tokens: 2048, output_tokens: 12 } },
  })
  usage.finish('toolUse')
  usage.start()
  time += 14
  usage.finish('aborted')

  assert.deepEqual(
    usage.records().map(({ outcome, durationMs, firstTextMs, inputTokens }) => ({
      outcome,
      durationMs,
      firstTextMs,
      inputTokens,
    })),
    [
      { outcome: 'completed', durationMs: 18, firstTextMs: 8, inputTokens: 2048 },
      { outcome: 'cancelled', durationMs: 14, firstTextMs: null, inputTokens: null },
    ],
  )
})

test('closes a dispatched POST once on the first terminal event, even if the turn fails', () => {
  const seen = []
  const usage = responsesUsage(
    () => 10,
    (call) => seen.push(call),
  )
  const at = Date.UTC(2027, 0, 1) - 1
  const incomplete = {
    type: 'response.incomplete',
    response: {
      model: 'gpt-6.3-astra-snapshot',
      status: 'incomplete',
      usage: { input_tokens: 20, output_tokens: 5, output_tokens_details: { reasoning_tokens: 2 } },
    },
  }

  usage.start()
  usage.dispatched('first', String(at), 'gpt-6.3-astra')
  usage.observe(incomplete)
  usage.observe(incomplete)
  usage.finish('error')
  assert.equal(usage.records().length, 1)
  assert.deepEqual(
    seen.map(({ durationMs, firstTextMs, ...call }) => call),
    [
      {
        id: 'first',
        dispatchedAt: at,
        route: 'openai-responses',
        modelId: 'gpt-6.3-astra-snapshot',
        outcome: 'incomplete',
        inputTokens: 20,
        outputTokens: 5,
        reasoningTokens: 2,
        totalTokens: null,
        cacheReadTokens: null,
        cacheWriteTokens: null,
      },
    ],
  )
})
