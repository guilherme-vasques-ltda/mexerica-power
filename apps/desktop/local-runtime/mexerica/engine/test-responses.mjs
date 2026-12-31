import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { setTimeout } from 'node:timers/promises'

import {
  saveSummarySettings,
  summaryScope,
} from '../../../electron/main/mexerica/engine/background-summary-settings.ts'
import { bindingSession } from '../../../electron/main/mexerica/engine/bindings.ts'
import { executeTurn } from '../../../electron/main/mexerica/engine/execute-turn.ts'
import { EngineHost } from '../../../electron/main/mexerica/engine/host.ts'
import { verifiedProgram } from '../../../electron/main/mexerica/engine/profile.ts'
import { runTurn } from '../../../electron/main/mexerica/engine/turn.ts'

const baseUrl = 'https://api.openai.com/v1'
const key = 'sk-synthetic-test-value'
const catalogModel = 'gpt-6.3-astra'
const name = 'list_projects'
const encrypted = 'opaque-reasoning-fixture'
const finish = (output) => ({
  type: 'response.completed',
  response: {
    id: 'resp_fixture',
    status: 'completed',
    output,
    usage: { input_tokens: 7, output_tokens: 8, total_tokens: 15 },
  },
})
const functionCall = (args = '{"filter":"shared"}') => ({
  type: 'function_call',
  id: 'fc_fixture',
  call_id: 'call_fixture',
  name,
  arguments: args,
  status: 'completed',
})

function itemEvents(item, deltas = [], output_index = 0) {
  const opening = { ...item, status: 'in_progress' }

  if (item.type === 'function_call') opening.arguments = ''
  if (item.type === 'message') opening.content = []

  return [
    { type: 'response.output_item.added', output_index, item: opening },
    ...deltas.map((delta) => ({ ...delta, output_index })),
    { type: 'response.output_item.done', output_index, item },
  ]
}

function message(id, chunks, type = 'output_text', leading = []) {
  const item = {
    type: 'message',
    id: `msg_${id}`,
    role: 'assistant',
    status: 'completed',
    phase: 'final_answer',
    content: [{ type, [type === 'refusal' ? 'refusal' : 'text']: chunks.join('') }],
  }
  const events = itemEvents(
    item,
    chunks.map((delta) => ({ type: `response.${type}.delta`, delta })),
    leading.length,
  )

  return [
    ...leading.flatMap((entry, index) => itemEvents(entry, [], index)),
    ...events,
    finish([...leading, item]),
  ]
}

function sse(events, beforeEnd) {
  return new Response(
    new ReadableStream({
      async start(controller) {
        const write = (event) =>
          controller.enqueue(
            new TextEncoder().encode(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`),
          )

        for (const event of events.slice(0, -1)) write(event)
        await beforeEnd?.()
        write(events.at(-1))
        controller.close()
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  )
}

function receivedFacts(input) {
  let decision = null
  let restriction = null
  const sources = []

  for (const item of input) {
    if (item.type === 'function_call_output') sources.push(...JSON.parse(item.output).sources)
    if (item.role !== 'user') continue
    const text =
      typeof item.content === 'string'
        ? item.content
        : item.content.map((part) => part.text ?? '').join('\n')

    for (const line of text.split('\n')) {
      if (line.startsWith('Decision: ')) decision = line.slice('Decision: '.length)
      if (line.startsWith('Restriction: ')) restriction = line.slice('Restriction: '.length)
    }
  }

  return {
    decision,
    restriction,
    source: sources.findLast(({ claim }) => claim === decision) ?? null,
  }
}

function setup(t, file, upstream, run = async () => 'No projects', model = catalogModel, count) {
  const root = mkdtempSync(path.join(tmpdir(), 'engine-responses-'))
  const store = new Map()
  const sent = []
  const counted = []
  const errors = []
  const identity = { owner: 'owner', device: 'device', server: 'https://example.invalid' }
  const host = new EngineHost({
    root,
    file,
    identity: () => identity,
    keys: {
      get: async (id) => store.get(id) ?? null,
      set: async (id, value) => store.set(id, value),
      delete: async (id) => store.delete(id),
    },
    tools: [
      {
        name,
        description: 'List projects',
        parameters: {
          type: 'object',
          properties: { filter: { type: 'string' } },
          required: ['filter'],
          additionalProperties: false,
        },
        run,
      },
    ],
  })

  t.mock.method(globalThis, 'fetch', async (url, options) => {
    try {
      assert.equal(options.headers.authorization, `Bearer ${key}`)
      assert.equal(options.redirect, 'manual')
      assert.ok(!options.body.includes(key))
      const body = JSON.parse(options.body)

      assert.equal(body.model, model)
      if (String(url) === `${baseUrl}/responses/input_tokens`) {
        assert.ok(count)
        assert.equal(body.max_output_tokens, undefined)
        assert.equal(body.prompt_cache_key, undefined)
        counted.push(body)

        return count(body)
      }
      assert.equal(String(url), `${baseUrl}/responses`)
      assert.equal(body.stream, true)
      assert.equal(body.store, false)
      assert.equal(body.parallel_tool_calls, false)
      assert.deepEqual(body.include, ['reasoning.encrypted_content'])
      assert.equal(body.reasoning, undefined)
      assert.equal(body.previous_response_id, undefined)
      assert.equal(body.conversation, undefined)
      sent.push(body)

      return await upstream(body, options, sent.length)
    } catch (error) {
      errors.push(error)
      throw error
    }
  })
  t.after(() => {
    host.close()
    rmSync(root, { recursive: true, force: true })
    assert.deepEqual(errors, [])
  })
  let { instanceId: id } = host.create()
  const connection = { protocol: 'openai-chat', model, baseUrl }
  const chunks = []

  return {
    sent,
    chunks,
    counted,
    newAccount() {
      identity.owner = 'other-owner'
      id = host.create().instanceId
    },
    connect: async () => {
      await host.connect(id, connection, key)
      assert.equal(JSON.parse([...store.values()].at(-1)).protocol, 'openai-chat')
    },
    turn: (prompt, options) =>
      host.turn(id, {
        conversation: 'fixture',
        prompt,
        systemPrompt: 'Existing authorization only.',
        text: (part) => chunks.push(part),
        ...options,
      }),
    usage: async () => (await host.probe(id)).tokens,
  }
}

export function responsesSessions(file) {
  test(
    'an edit during background compaction survives a provider outage without repeating an action',
    {
      timeout: 60_000,
    },
    async (t) => {
      const home = mkdtempSync(path.join(tmpdir(), 'engine-summary-continuity-'))
      const session = bindingSession()
      const account = new AbortController()
      t.after(() => {
        account.abort()
        session.cancelActive()
        rmSync(home, { recursive: true, force: true })
      })

      const previous = 'Recife'
      const decision = 'Olinda'
      const restriction = 'Keep the existing reservation.'
      const source = { claim: decision, document: 'itinerary.txt', page: 2 }
      const receipt = JSON.stringify({ sources: [source], reference: 'reservation-fixture' })
      const call = functionCall()
      const called = [...itemEvents(call), finish([call])]
      const compacted = { type: 'compaction', id: 'cmp_old', encrypted_content: 'stale-fixture' }
      const started = Promise.withResolvers()
      const compact = Promise.withResolvers()
      const sent = []
      const chunks = []
      const errors = []
      let toolRuns = 0
      let preparations = 0
      const readKey = async () => key

      t.mock.method(globalThis, 'fetch', async (url, options) => {
        try {
          assert.equal(options.headers.authorization, `Bearer ${key}`)
          const body = JSON.parse(options.body)
          assert.equal(body.model, catalogModel)
          if (String(url) === `${baseUrl}/responses/compact`) {
            preparations++
            started.resolve(body)

            return await compact.promise
          }
          assert.equal(String(url), `${baseUrl}/responses`)
          sent.push(body)
          switch (sent.length) {
            case 1:
            case 5:
              return sse(called)
            case 2:
              return sse(message('reserved', ['Reservation kept.']))
            case 3: {
              const events = message('measured', ['Noted.'])
              events.at(-1).response.usage = {
                input_tokens: 200_000,
                output_tokens: 8,
                total_tokens: 200_008,
              }
              return sse(events)
            }
            case 4:
              return new Response(null, { status: 503 })
            case 6:
              return sse(message('resumed', [JSON.stringify(receivedFacts(body.input))]))
            default:
              return assert.fail('Unexpected provider retry')
          }
        } catch (error) {
          errors.push(error)
          throw error
        }
      })

      const conversation = 'fixture-conversation'
      const scope = {
        team: 'fixture-team',
        chat: 'fixture-chat',
        model: catalogModel,
        revision: 'fixture-binding',
      }
      const access = {
        ...scope,
        sessionEpoch: 'fixture-epoch',
        instanceId: 'fixture-device',
        token: () => '',
      }
      const historyId = JSON.stringify([scope.revision, conversation])
      const limits = { prepareAt: 150_000, applyAt: 200_000 }
      const summaryScopeKey = JSON.stringify([summaryScope(scope), access.sessionEpoch])
      const offer = () => session.summaries.offer(conversation, summaryScopeKey, limits)
      const ready = {
        account: 'fixture-account',
        identity: {
          owner: 'fixture-owner',
          device: 'fixture-device',
          server: 'https://example.invalid',
        },
        folder: home,
        home,
        bytes: verifiedProgram(file),
        connection: { protocol: 'openai-responses', model: catalogModel, baseUrl, key: readKey },
        binding: { revision: scope.revision },
        check() {},
        session,
        tools: [
          {
            name,
            description: 'List projects',
            parameters: {
              type: 'object',
              properties: { filter: { type: 'string' } },
              required: ['filter'],
            },
            async run(args) {
              assert.deepEqual(args, { filter: 'shared' })
              toolRuns++

              return receipt
            },
          },
        ],
      }
      const turn = (prompt) =>
        executeTurn(
          ready,
          {
            conversation,
            access,
            revision: scope.revision,
            prompt,
            text: (part) => chunks.push(part),
          },
          { currentBinding: async () => ready.binding, monitorAccount: () => account.signal },
        )

      await turn('Check the existing reservation.')
      assert.equal(toolRuns, 1)
      assert.ok(offer())
      saveSummarySettings(home, scope, limits)
      const original = `Decision: ${previous}\nRestriction: ${restriction}`
      await turn(original)
      assert.equal(
        offer()?.phase,
        'preparing',
        JSON.stringify({
          offer: offer(),
          contextManagement: sent.at(-1).context_management,
          usage: session.tokens,
        }),
      )
      const compactRequest = await started.promise
      assert.equal(receivedFacts(compactRequest.input).decision, previous)
      const history = session.histories.get(historyId)
      // Simulate the edit at the engine transcript boundary while the provider still has its old copy.
      const edited = history.messages.findLast(({ role }) => role === 'user')
      const content = edited.content.find(({ type }) => type === 'text')
      assert.equal(content.text, original)
      content.text = original.replace(previous, decision)
      const saved = structuredClone(history.messages)

      compact.resolve(
        Response.json({
          object: 'response.compaction',
          output: [compacted],
          usage: { input_tokens: 200_000, output_tokens: 700 },
        }),
      )
      while (offer()?.phase === 'preparing') await setTimeout(5, undefined, { signal: t.signal })
      assert.equal(offer()?.phase, 'ready')

      await assert.rejects(turn('Resume the itinerary.'), /complete/u)
      assert.deepEqual(session.histories.get(historyId).messages, saved)
      assert.equal(offer()?.phase, 'waiting')
      await assert.rejects(turn('Resume the itinerary.'), /complete/u)
      assert.deepEqual(session.histories.get(historyId).messages, saved)
      await turn('Resume the itinerary.')

      for (const body of sent.slice(3)) {
        assert.equal(body.prompt_cache_key, compactRequest.prompt_cache_key)
        assert.ok(body.context_management)
        assert.ok(!body.input.some(({ type }) => type === 'compaction'))
        assert.deepEqual(receivedFacts(body.input), { decision, restriction, source })
        assert.deepEqual(
          body.input.filter(({ call_id }) => call_id === call.call_id).map(({ type }) => type),
          ['function_call', 'function_call_output'],
        )
        assert.equal(body.input.find(({ type }) => type === 'function_call_output').output, receipt)
      }
      const resumed = session.histories.get(historyId)

      assert.deepEqual(resumed.messages.slice(0, saved.length), saved)
      assert.deepEqual(JSON.parse(chunks.at(-1)), { decision, restriction, source })
      assert.deepEqual([...session.histories.keys()], [historyId])
      assert.equal(preparations, 1)
      assert.equal(toolRuns, 1)
      assert.deepEqual(errors, [])
    },
  )

  test('image rejection triggers one safe retry without replacing the original history', async (t) => {
    const home = mkdtempSync(path.join(tmpdir(), 'engine-image-'))
    const bytes = verifiedProgram(file)
    const history = [
      {
        role: 'user',
        content: ['YQ==', 'Yg==', 'Yw=='].map((data) => ({
          type: 'image',
          data,
          mimeType: 'image/png',
        })),
        timestamp: 1,
      },
    ]
    const sent = []
    const recorded = []
    const clean = structuredClone(history)
    let scenario = 'retry'
    let authorizations = 0

    t.after(() => rmSync(home, { recursive: true, force: true }))
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      assert.equal(url, `${baseUrl}/responses`)
      const body = JSON.parse(options.body)

      sent.push(body)
      if ((scenario === 'retry' && sent.length === 2) || scenario === 'vision')
        return sse(message('after_image', ['Resposta de teste.']))

      return Response.json(
        {
          error: {
            type: 'invalid_request_error',
            code: 'invalid_image',
            message: 'redacted-fixture',
          },
        },
        { status: scenario === 'uncertain' ? 500 : 400 },
      )
    })
    const turn = (previous, responsesInput) =>
      runTurn(
        {
          home,
          bytes,
          protocol: 'openai-responses',
          model: catalogModel,
          history: previous,
          responses: { key: 'fixture-key' },
          responsesInput,
          tools: [],
          signal: new AbortController().signal,
          check: () => {},
          key: async () => key,
        },
        baseUrl,
        {
          prompt: 'Continue.',
          text: () => {},
          onModelCall: (call) => recorded.push(call),
        },
      )
    const images = (body) =>
      body.input
        .flatMap(({ content }) => (Array.isArray(content) ? content : []))
        .filter(({ type }) => type === 'input_image')

    const reply = await turn(history)
    assert.equal(sent.length, 2)
    assert.equal(images(sent[0]).length, 3)
    assert.equal(images(sent[1]).length, 0)
    for (const number of [1, 2, 3]) {
      assert.match(JSON.stringify(sent[0]), new RegExp(`Image ${number}\\.`, 'u'))
      assert.match(
        JSON.stringify(sent[1]),
        new RegExp(`Image ${number}\\. Image kept in the conversation`, 'u'),
      )
    }
    assert.deepEqual(reply.history[0], clean[0])
    assert.deepEqual(history, clean)
    assert.equal(recorded.length, 1)
    assert.equal(recorded[0].totalTokens, 15)

    scenario = 'vision'
    await turn(reply.history)
    assert.deepEqual(images(sent[2]), images(sent[0]))
    scenario = 'always reject'
    await assert.rejects(turn(history), /complete/)
    assert.equal(sent.length, 5)
    scenario = 'uncertain'
    await assert.rejects(turn(history), /complete/)
    assert.equal(sent.length, 6)
    scenario = 'mixed'
    await assert.rejects(
      turn(history, (body) => {
        authorizations++
        body.input.at(-1).content.push({ type: 'input_file', file_data: 'synthetic' })
      }),
      /complete/,
    )
    assert.equal(sent.length, 7)
    assert.equal(authorizations, 1)
    assert.ok(sent[6].input.at(-1).content.some(({ type }) => type === 'input_file'))
  })

  test(
    'OpenAI Responses sends decisions and sources before compaction and replays the opaque result in scope',
    { timeout: 30000 },
    async (t) => {
      const decision = 'Use the violet cover; keep the title.'
      const formerDecision = 'Use the gray cover.'
      const restriction = 'Do not share the draft outside the team.'
      const source = { claim: decision, document: 'cover-notes.txt', page: 7 }
      const formerSource = { claim: formerDecision, document: 'old-draft.txt', page: 2 }
      const compact = { type: 'compaction', id: 'cmp_fixture', encrypted_content: 'opaque-fixture' }
      const call = functionCall()
      const longResult = JSON.stringify({
        sources: [source, formerSource],
        entries: 'synthetic project row; '.repeat(25000),
      })
      const recorded = []
      const fixtureSnapshots = new Map()
      let deny = false
      const { sent, counted, chunks, connect, newAccount, turn } = setup(
        t,
        file,
        (body, _, index) => {
          if (index === 1) return sse([...itemEvents(call), finish([call])])
          if (index === 2) return sse(message('agreed', ['Agreed.']))
          if (index === 3) {
            assert.ok(body.context_management)
            assert.ok(JSON.stringify(body.input).includes(formerDecision))
            for (const type of ['function_call', 'function_call_output'])
              assert.ok(
                body.input.some((item) => item.type === type && item.call_id === call.call_id),
              )
            const facts = receivedFacts(body.input)

            assert.deepEqual(facts, { decision, restriction, source })
            fixtureSnapshots.set(compact.encrypted_content, facts)
            const events = message('compacted', ['Context kept.'], 'output_text', [compact])

            events.at(-1).response.usage.input_tokens_details = { cached_tokens: 1024 }
            events.at(-1).response.usage.input_tokens = 220000
            events.at(-1).response.usage.total_tokens = 220008

            return sse(events)
          }
          if (index === 4) {
            const checkpoint = body.input.find(({ type }) => type === 'compaction')

            assert.deepEqual(checkpoint, compact)
            assert.ok(!body.input.some(({ call_id }) => call_id === call.call_id))
            assert.ok(!JSON.stringify(body.input).includes(longResult))
            assert.deepEqual(receivedFacts(body.input), {
              decision: null,
              restriction: null,
              source: null,
            })

            return sse(
              message('resumed', [
                JSON.stringify(fixtureSnapshots.get(checkpoint.encrypted_content)),
              ]),
            )
          }
          assert.ok(!JSON.stringify(body.input).includes('violet cover'))
          assert.ok(!body.input.some(({ id }) => id === compact.id))

          return sse(message('separate', [JSON.stringify(receivedFacts(body.input))]))
        },
        async () => longResult,
        catalogModel,
        () =>
          deny
            ? new Response(null, { status: 403 })
            : Response.json({ object: 'response.input_tokens', input_tokens: 220000 }),
      )
      await connect()
      const before = Date.now()

      await turn(`Decision: ${formerDecision}\nRestriction: ${restriction}`, {
        onModelCall: (call) => recorded.push(call),
      })
      assert.equal(recorded.length, 2)
      assert.notEqual(recorded[0].id, recorded[1].id)
      for (const call of recorded) {
        assert.match(call.id, /^[0-9a-f-]{36}$/)
        assert.equal(call.route, 'openai-responses')
        assert.equal(call.outcome, 'completed')
        assert.equal(call.totalTokens, 15)
        assert.ok(call.dispatchedAt >= before && call.dispatchedAt <= Date.now())
      }
      assert.deepEqual(counted[0].input, sent[1].input)
      assert.deepEqual(counted[0].tools, sent[1].tools)
      deny = true
      await assert.rejects(turn('This count is not authorized.'), /complete/)
      assert.equal(sent.length, 2)
      assert.equal(counted.length, 2)
      deny = false
      const { usage } = await turn(`Decision: ${decision}`)

      assert.equal(usage.inputTokens, 218976)
      assert.equal(usage.cachedReadTokens, 1024)
      assert.equal(usage.cachedWriteTokens, undefined)
      assert.equal(sent[0].prompt_cache_key, sent[2].prompt_cache_key)
      await turn('What did we decide, what is the restriction, and which source supports it?')
      assert.deepEqual(JSON.parse(chunks.at(-1)), { decision, restriction, source })
      assert.ok(JSON.stringify(sent[3].input).length < JSON.stringify(sent[2].input).length / 4)
      await turn('What source still applies?', {
        systemPrompt: 'Do not use prior project sources.',
      })
      assert.notEqual(sent[4].prompt_cache_key, sent[3].prompt_cache_key)
      assert.deepEqual(JSON.parse(chunks.at(-1)), {
        decision: null,
        restriction: null,
        source: null,
      })
      newAccount()
      await connect()
      await turn('Decision: Use an independent cover.')
      assert.notEqual(sent[5].prompt_cache_key, sent[3].prompt_cache_key)
      assert.deepEqual(JSON.parse(chunks.at(-1)), {
        decision: 'Use an independent cover.',
        restriction: null,
        source: null,
      })
      t.diagnostic(
        'Snapshot contents are simulated from provider input; only transport and scope are verified.',
      )
    },
  )

  test(
    'OpenAI Responses streams, runs one validated tool, resumes and preserves refusals',
    { timeout: 30000 },
    async (t) => {
      const partial = Promise.withResolvers()
      const reasoning = {
        type: 'reasoning',
        id: 'rs_fixture',
        encrypted_content: encrypted,
        summary: [],
      }
      const call = functionCall()
      let calls = 0
      const { sent, chunks, connect, turn, usage } = setup(
        t,
        file,
        (body, _, index) => {
          assert.equal(body.input[0].content, 'Existing authorization only.')
          assert.equal(body.tools.length, 1)
          assert.equal(body.tools[0].name, name)
          if (index === 1) {
            return sse([
              ...itemEvents(reasoning),
              ...itemEvents(
                call,
                [
                  { type: 'response.function_call_arguments.delta', delta: '{"filter":' },
                  { type: 'response.function_call_arguments.delta', delta: '"shared"}' },
                ],
                1,
              ),
              finish([reasoning, call]),
            ])
          }
          if (index === 2) return sse(message('answer', ['alpha', 'beta']), () => partial.promise)
          if (index === 3) return sse(message('refusal', ['Not available'], 'refusal'))

          return sse(message('continue', ['continued']))
        },
        async (args) => {
          assert.deepEqual(args, { filter: 'shared' })
          calls++

          return 'Permission declined by the tool host'
        },
      )

      await connect()
      await turn('First user message', {
        text(part) {
          chunks.push(part)
          partial.resolve()
        },
      })
      assert.deepEqual(chunks.splice(0), ['alpha', 'beta'])
      const [reason, search, result] = sent[1].input.filter((part) =>
        ['reasoning', 'function_call', 'function_call_output'].includes(part.type),
      )

      assert.equal(reason.encrypted_content, encrypted)
      assert.equal(search.call_id, call.call_id)
      assert.equal(result.call_id, call.call_id)
      assert.equal(result.output, 'Permission declined by the tool host')
      await turn('Resume the same conversation')
      assert.deepEqual(chunks.splice(0), ['Not available'])
      assert.ok(sent[2].input.some((part) => part.type === 'function_call_output'))
      assert.ok(
        sent[2].input.some((part) => part.id === 'msg_answer' && part.phase === 'final_answer'),
      )
      assert.equal(calls, 1)
      assert.equal(await usage(), 45)
      await connect()
      await turn('Start under a new credential revision')
      assert.deepEqual(chunks, ['continued'])
      assert.equal(await usage(), 15)
      assert.ok(!JSON.stringify(sent[3]).includes(encrypted))
      assert.ok(!JSON.stringify(sent[3]).includes('First user message'))
    },
  )

  test(
    'OpenAI Responses sends a long prompt for a model outside the Pi catalog',
    { timeout: 30000 },
    async (t) => {
      const prompt = 'word '.repeat(30_000)
      const { sent, counted, chunks, connect, turn } = setup(
        t,
        file,
        (body) => {
          assert.ok(body.input.at(-1).content?.[0]?.text === prompt)
          assert.equal(body.context_management, undefined)

          return sse(message('long_unlisted', ['accepted']))
        },
        undefined,
        'gpt-6.3-astra-unlisted-fixture',
      )

      await connect()
      await turn(prompt)
      assert.equal(sent.length, 1)
      assert.equal(counted.length, 0)
      assert.deepEqual(chunks, ['accepted'])
    },
  )

  test(
    'OpenAI Responses replays reasoning from outside the Pi catalog around a tool call',
    { timeout: 30000 },
    async (t) => {
      const reasoning = {
        type: 'reasoning',
        id: 'rs_unknown_model',
        encrypted_content: encrypted,
        summary: [],
      }
      const call = functionCall()
      let calls = 0
      const { sent, chunks, connect, turn } = setup(
        t,
        file,
        (body, _, index) => {
          if (index === 1) return sse([...itemEvents(reasoning), finish([reasoning])])
          assert.equal(
            body.input.find((item) => item.type === 'reasoning')?.encrypted_content,
            encrypted,
          )
          if (index === 2) return sse([...itemEvents(call), finish([call])])

          assert.ok(
            body.input.some(
              (item) =>
                item.type === 'function_call_output' &&
                item.call_id === call.call_id &&
                item.output === 'Project result',
            ),
          )

          return sse(message('unknown_model', ['continued']))
        },
        async (args) => {
          assert.deepEqual(args, { filter: 'shared' })
          calls++

          return 'Project result'
        },
        'future-reasoning-fixture',
      )

      await connect()
      await turn('Start with the unlisted model')
      await turn('Continue with a tool')
      assert.equal(sent.length, 3)
      assert.equal(calls, 1)
      assert.deepEqual(chunks, ['continued'])
    },
  )

  test(
    'OpenAI Responses accepts text-only output without a reasoning item',
    { timeout: 30000 },
    async (t) => {
      const { sent, chunks, connect, turn } = setup(
        t,
        file,
        () => sse(message('plain', ['plain text'])),
        undefined,
        'gpt-4.1-mini',
      )

      await connect()
      await turn('Respond with plain text')
      assert.equal(sent.length, 1)
      assert.deepEqual(chunks, ['plain text'])
    },
  )

  test(
    'OpenAI Responses propagates cancel and does not commit the interrupted answer',
    { timeout: 30000 },
    async (t) => {
      const abort = new AbortController()
      const upstreamAborted = Promise.withResolvers()
      const { sent, chunks, connect, turn, usage } = setup(t, file, (_, options, index) => {
        if (index !== 2) return sse(message('answer', ['ok']))
        const events = message('cancel', ['partial'])

        options.signal.addEventListener('abort', upstreamAborted.resolve, { once: true })

        return sse(events, () => upstreamAborted.promise)
      })

      await connect()
      await turn('completed turn')
      await assert.rejects(
        turn('discard this turn', { signal: abort.signal, text: () => abort.abort() }),
        { name: 'AbortError' },
      )
      await upstreamAborted.promise
      assert.equal(await usage(), 15)
      await turn('new turn')
      assert.deepEqual(chunks, ['ok', 'ok'])
      assert.ok(JSON.stringify(sent[2]).includes('completed turn'))
      assert.ok(!JSON.stringify(sent[2]).includes('discard this turn'))
    },
  )

  test(
    'OpenAI Responses refuses invalid or repeated calls without retrying',
    { timeout: 30000 },
    async (t) => {
      const call = functionCall()
      const invalid = functionCall('{"filter":"shared"')
      const failed = { type: 'response.failed', response: { status: 'failed' } }
      const replies = [
        [...itemEvents(invalid), finish([invalid])],
        [...itemEvents(call).slice(0, 1), finish([call])],
        [...itemEvents(call), ...itemEvents(call, [], 1), finish([call, call])],
        itemEvents(call),
        [...itemEvents(call), finish([call])],
        [failed],
        [...itemEvents(call), finish([call])],
      ]
      let calls = 0
      const metered = []
      const { sent, connect, turn, usage } = setup(
        t,
        file,
        (_, __, index) => {
          assert.ok(replies[index - 1], 'Unexpected provider retry')

          return sse(replies[index - 1])
        },
        async () => {
          calls++

          return 'Recorded by the tool host'
        },
      )

      await connect()
      for (let index = 1; index <= 4; index++) {
        await assert.rejects(turn('bad response'), /complete/)
        assert.equal(sent.length, index)
        assert.equal(calls, 0)
      }
      await assert.rejects(
        turn('fails after dispatch', { onModelCall: (call) => metered.push(call) }),
        /complete/,
      )
      assert.equal(sent.length, 6)
      assert.equal(calls, 1)
      assert.deepEqual(
        metered.map(({ outcome, totalTokens }) => [outcome, totalTokens]),
        [
          ['completed', 15],
          ['failed', null],
        ],
      )
      await assert.rejects(turn('provider repeats the same call id'), /complete/)
      assert.equal(sent.length, 7)
      assert.equal(calls, 1)
      assert.equal(await usage(), 0)
    },
  )
}
