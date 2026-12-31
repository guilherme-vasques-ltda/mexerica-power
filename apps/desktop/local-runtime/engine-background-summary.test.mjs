import assert from 'node:assert/strict'
import test from 'node:test'

import { prepareOpenAiSummary } from '../electron/main/mexerica/engine/background-summary-request.ts'
import { BackgroundSummaries } from '../electron/main/mexerica/engine/background-summary.ts'
import { responsesContext } from './mexerica/engine/responses-context.mjs'

const model = 'gpt-6.3-astra'
const scope = 'account/team/chat/epoch'
const system = { role: 'developer', content: 'Use verified notes.' }
const user = (content) => ({ role: 'user', content })
const assistant = (content) => ({ role: 'assistant', content })
const original = [system, user('Keep the violet cover.'), assistant('Understood.')]
const newTurn = [...original, user('Use the revised subtitle.'), assistant('Understood.')]
const after = [...newTurn, user('What do we keep?')]
const account = new AbortController()
const options = { model, tools: [] }
const key = async () => 'sk-fixture-only'
const beforeNative = 380_000
const create = (args) =>
  responsesContext({ window: 480_000, output: 5_000, key: 'fixture', ...args })
const completed = (used, output = []) => ({
  type: 'response.completed',
  response: { status: 'completed', output, usage: { input_tokens: used } },
})
const opaque = { type: 'compaction', id: 'cmp_fixture', encrypted_content: 'fixture-summary' }
const initialUser = {
  type: 'message',
  role: 'user',
  content: [{ type: 'input_text', text: 'Keep the violet cover.' }],
}
const result = () =>
  Response.json({
    object: 'response.compaction',
    output: [initialUser, opaque],
    usage: { input_tokens: 150_000, output_tokens: 700 },
  })
const tick = () => new Promise((resolve) => setImmediate(resolve))

for (const applyAt of [200_000, 300_000]) {
  test(`prepares once at 150K, keeps chatting, and compacts at ${applyAt / 1000}K`, async () => {
    const request = Promise.withResolvers()
    const sends = []
    const manager = new BackgroundSummaries((source, modelId, readKey, signal) =>
      prepareOpenAiSummary(source, modelId, readKey, signal, async (url, init) => {
        sends.push({ url, body: JSON.parse(init.body) })

        return request.promise
      }),
    )
    const settings = { prepareAt: 150_000, applyAt }
    const begin = (limits = settings, id = 'chat') =>
      manager.turn(id, scope, limits, model, key, account.signal)
    const report = async (turn, input, usage) => {
      const context = create(turn)
      const projected = await context.prepare({ ...options, input })

      context.observe(completed(usage))
      turn.finish(context.preparation())

      return projected
    }

    await report(begin(null), original, 150_000)
    assert.equal(sends.length, 0)
    await report(begin(), original, 149_999)
    assert.equal(sends.length, 0)
    await report(begin(), original, 150_000)
    assert.equal(manager.offer('chat', scope, settings)?.phase, 'preparing')
    await tick()
    assert.equal(sends.length, 1)
    assert.equal(sends[0].url, 'https://api.openai.com/v1/responses/compact')
    assert.deepEqual(sends[0].body, {
      model,
      input: original.slice(1),
      prompt_cache_key: 'fixture',
    })

    const pending = await report(begin(), newTurn, applyAt - 1)
    assert.deepEqual(pending.input, newTurn)
    assert.equal(pending.context_management[0].compact_threshold, beforeNative)
    assert.equal(begin(settings, 'other-tab').prepared, undefined)

    request.resolve(result())
    await tick()
    assert.equal(manager.offer('chat', scope, settings)?.phase, 'ready')
    assert.equal(begin().prepared, undefined)
    await report(begin(), newTurn, applyAt)
    const next = await report(begin(), after, 2_000)
    assert.deepEqual(next.input, [system, initialUser, opaque, ...after.slice(original.length)])
    assert.equal(manager.offer('chat', scope, settings)?.phase, 'applied')
    assert.equal(sends.length, 1)
    assert.deepEqual(after.slice(0, original.length), original)

    const disabled = await report(begin(null), after, applyAt)
    assert.deepEqual(disabled.input, after)
    assert.equal(sends.length, 1)
  })
}

test('a delayed result cannot cross model, account, cancellation or epoch', async () => {
  for (const change of ['model', 'account', 'stop', 'epoch']) {
    const pending = Promise.withResolvers()
    const account = new AbortController()
    let jobSignal
    let calls = 0
    const manager = new BackgroundSummaries(async (_source, _model, _key, signal) => {
      jobSignal = signal
      calls++

      return pending.promise
    })
    const limits = { prepareAt: 150_000, applyAt: 200_000 }
    const begin = (nextScope = scope) =>
      manager.turn('a', nextScope, limits, model, key, account.signal)
    begin().finish({ used: 0, nativeAt: beforeNative })
    begin().finish({ used: 200_000, nativeAt: beforeNative, source: {} })
    await tick()
    assert.equal(calls, 1)
    if (change === 'account') account.abort()
    if (change === 'stop') manager.cancel('a', true)
    if (change === 'model' || change === 'epoch') begin(`${scope}/${change}`)
    assert.equal(jobSignal.aborted, true)
    pending.resolve({ authority: 'fixture', length: 3, digest: 'fixture', items: [opaque] })
    await tick()
    assert.equal(
      begin(change === 'stop' || change === 'account' ? scope : `${scope}/${change}`).prepared,
      undefined,
    )
  }
})

test('no dispatch for invalid model budget, failure does not retry the same cycle', async () => {
  const manager = new BackgroundSummaries(async () => {
    count++
    throw Error('simulated provider failure')
  })
  let count = 0
  const limits = { prepareAt: 150_000, applyAt: 300_000 }
  const begin = () => manager.turn('a', scope, limits, model, key, account.signal)
  const reading = { used: 151_000, nativeAt: 200_000, source: {} }

  begin().finish(reading)
  begin().finish(reading)
  assert.equal(count, 0)
  begin().finish({ ...reading, nativeAt: beforeNative })
  begin().finish({ ...reading, nativeAt: beforeNative })
  await tick()
  assert.equal(manager.offer('a', scope, limits)?.phase, 'failed')
  begin().finish({ ...reading, nativeAt: beforeNative })
  assert.equal(count, 1)
})

test('expiry and native compaction discard preparation without a repeat request', async () => {
  for (const discard of ['expiry', 'native']) {
    let clock = 0
    let attempts = 0
    const summaries = new BackgroundSummaries(
      async () => {
        attempts++

        return { authority: 'fixture', digest: 'fixture', length: 3, items: [opaque] }
      },
      () => clock,
    )
    const limits = { prepareAt: 150_000, applyAt: 300_000 }
    const turn = () => summaries.turn('chat', scope, limits, model, key, account.signal)
    const reading = { nativeAt: beforeNative, used: 151_000, source: {} }

    turn().finish(reading)
    turn().finish(reading)
    await tick()
    assert.equal(summaries.offer('chat', scope, limits)?.phase, 'ready')
    if (discard === 'expiry') clock += 11 * 60_000
    turn().finish({
      ...reading,
      used: 300_000,
      nativeCompacted: discard === 'native',
    })
    assert.equal(turn().prepared, undefined)
    await tick()
    assert.equal(attempts, 1)
  }
})

test('does not promote a new summary after an unmeasured reply until usage is measured again', async () => {
  const delayed = Promise.withResolvers()
  const summaries = new BackgroundSummaries(() => delayed.promise)
  const limits = { prepareAt: 150_000, applyAt: 200_000 }
  const turn = () => summaries.turn('chat', scope, limits, model, key, account.signal)
  const reading = { nativeAt: beforeNative, used: 150_000, source: {} }

  turn().finish(reading)
  turn().finish(reading)
  await tick()
  turn().finish({ ...reading, used: 200_000 })
  turn().finish()
  delayed.resolve({ authority: 'fixture', digest: 'fixture', length: 3, items: [opaque] })
  await tick()
  assert.equal(turn().prepared, undefined)
  turn().finish({ ...reading, used: 200_000 })
  assert.ok(turn().prepared)
})

test('a new prefix or model does not accept the prepared result', async () => {
  const context = create({ prepareSummary: 150_000 })
  await context.prepare({ ...options, input: original })
  context.observe(completed(150_000))
  const source = context.preparation().source
  const prepared = await prepareOpenAiSummary(source, model, key, account.signal, async () =>
    result(),
  )
  assert.ok(prepared)

  for (const [input, modelId] of [
    [[...original.slice(0, 1), user('Change the cover.'), ...after.slice(2)], model],
    [after, 'gpt-6.2-sol'],
  ]) {
    const next = await create({ prepared }).prepare({ ...options, model: modelId, input })
    assert.deepEqual(next.input, input)
  }
})

test('an edited prefix cannot use a stale summary to make room around an unfinished tool call', async () => {
  const context = create({ prepareSummary: 150_000 })
  await context.prepare({ ...options, input: original })
  context.observe(completed(150_000))
  const prepared = await prepareOpenAiSummary(
    context.preparation().source,
    model,
    key,
    account.signal,
    async () => result(),
  )
  assert.ok(prepared)
  const pending = {
    type: 'function_call',
    call_id: 'call_pending',
    name: 'fixture',
    arguments: '{}',
  }
  const edited = [
    system,
    user('Use the corrected cover. ' + 'notes '.repeat(6000)),
    original[2],
    pending,
  ]
  const saved = structuredClone(edited)

  await assert.rejects(
    create({ window: 11_000, output: 1000, prepared }).prepare({ ...options, input: edited }),
    /context budget exceeded/u,
  )
  assert.deepEqual(edited, saved)
})

test('skips media before looking up a key and rejects unexpected replay items', async () => {
  const prefix = { authority: 'fixture', length: 4, digest: 'fixture', key: 'fixture' }
  const media = { role: 'user', content: [{ type: 'input_file', file_id: 'fixture' }] }
  assert.equal(
    await prepareOpenAiSummary(
      { ...prefix, input: [media] },
      model,
      () => assert.fail('must not read the key'),
      account.signal,
      () => assert.fail('must not call the provider'),
    ),
    undefined,
  )
  const rejected = await prepareOpenAiSummary(
    { ...prefix, input: [initialUser] },
    model,
    key,
    account.signal,
    async () =>
      Response.json({
        object: 'response.compaction',
        output: [{ type: 'function_call', name: 'untrusted' }, opaque],
        usage: { input_tokens: 150_000, output_tokens: 700 },
      }),
  )
  assert.equal(rejected, undefined)
})
