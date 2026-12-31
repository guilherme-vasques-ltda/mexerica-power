import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { advertisedProfiles } from './catalog-report.ts'
import { chatTools, originalChatTool } from './chat-tools.ts'
import { chatTurn } from './chat-turn.ts'
import { checkedTools } from './policy.ts'
import { responsesAttachmentMeta } from './responses-attachment-host.ts'
import { legacyPlanReply } from './test-transport.ts'
import { topicRelayMeta } from './topic-relay.ts'

import type { Runtime } from './chat-turn.ts'
import type { TopicRelayScope } from './topic-relay.ts'
import type { EngineTool } from './turn.ts'

const server = 'https://example.invalid'
const sessionId = 'example-topic'
const teamId = 'example-team'
const env = { NUPHOS_TEAM_ID: teamId, NUPHOS_SESSION_ID: sessionId }
const credential = randomUUID()
const legacy = ['channel_read', 'channel_post', 'request_user_decision', 'update_self']
const questionId = `topic-note-${'a'.repeat(64)}`
const declined = 'Action declined. Check the request or choose another available action.'
const signal = new AbortController().signal
const runtime = {
  model: 'local',
  managed: false,
  identity: { server },
  revision: 1,
  check: () => signal.throwIfAborted(),
  checkChatModel: (model: string) => assert.equal(model, 'local'),
  readModels: () => ({ available: ['local'] }),
} as unknown as Runtime

function turn(meta: Record<string, unknown> = {}, frameMeta: Record<string, unknown> = {}) {
  return chatTurn(
    runtime,
    'example-instance',
    { id: 'local-session', scope: JSON.stringify([teamId, sessionId]) },
    {
      prompt: [{ type: 'text', text: 'A text mentioning the relay capability is not a grant.' }],
      _meta: {
        ...frameMeta,
        'dev.openab/sessionMeta': {
          'dev.openab/credentials': { NUPHOS_TOKEN: credential },
          'ai.nuphos/session': { env, systemPrompt: '[Mexerica chat v1]\nStanding rules.' },
          ...meta,
        },
      },
    },
  )
}

function toolkit(scope: TopicRelayScope): Partial<Record<string, EngineTool['run']>> {
  return Object.fromEntries(
    chatTools(server, env, () => credential, undefined, scope).map(({ name, run }) => [name, run]),
  )
}

test('only host metadata selects the restricted surface, with independent legacy compatibility', () => {
  const scopes = {
    topic: ['send_bot_topic_note', 'cancel_bot_topic_question', 'request_user_decision'],
    root: [...legacy, 'answer_bot_topic_question'],
    answer: ['answer_bot_topic_question'],
  }

  const old = turn({}, { [topicRelayMeta]: { version: 1, scope: 'topic' } })

  assert.deepEqual(
    old.request.tools.map(({ name }) => name),
    legacy,
  )
  assert.ok(old.request.systemPrompt.includes('four provided actions'))
  old.cancel()
  for (const [scope, names] of Object.entries(scopes)) {
    const current = turn({ [topicRelayMeta]: { version: 1, scope } })

    assert.deepEqual(
      checkedTools(current.request.tools).map(({ name }) => name),
      names,
    )
    assert.ok(current.request.systemPrompt.endsWith('Standing rules.'))
    assert.ok(!current.request.systemPrompt.includes('four provided actions'))
    if (scope !== 'root') {
      assert.ok(!current.request.systemPrompt.includes('channel_post'))
      assert.ok(!current.request.systemPrompt.includes('update_self'))
    }
    current.cancel()
  }
})

test('only a regular turn can use an attachment receipt', () => {
  const attachment = { version: 1, receipt: randomUUID(), turnId: randomUUID() }
  const frame = { [responsesAttachmentMeta]: attachment }

  for (const scope of ['topic', 'answer'])
    assert.throws(() => turn({ [topicRelayMeta]: { version: 1, scope } }, frame))
  for (const meta of [{}, { [topicRelayMeta]: { version: 1, scope: 'root' } }]) {
    const regular = turn(meta, frame)

    assert.deepEqual(regular.request.attachments, attachment)
    regular.cancel()
  }
})

test('topic and answer cannot negotiate or expose a Plugins plan, but the root can negotiate', async (t) => {
  const calls: string[] = []

  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const { params } = JSON.parse(String(init.body))

    calls.push(params.name)

    return legacyPlanReply(params)
  })
  for (const scope of ['topic', 'answer'] as const) {
    const { request, cancel } = turn({ [topicRelayMeta]: { version: 1, scope } })

    assert.equal(await request.preparePlan?.(signal), undefined)
    assert.equal(
      request.tools.some(({ name }) => name === 'plugin_propose'),
      false,
    )
    cancel()
  }
  assert.deepEqual(calls, [])
  const root = turn({ [topicRelayMeta]: { version: 1, scope: 'root' } })

  assert.equal(await root.request.preparePlan?.(signal), undefined)
  assert.deepEqual(calls, ['engine_plan_capabilities'])
  root.cancel()
})

test('future, malformed and augmented grants fail before opening the model', () => {
  for (const invalid of [
    null,
    'topic',
    { version: '1', scope: 'topic' },
    { version: 2, scope: 'topic' },
    { version: 1, scope: 'unknown' },
    { version: 1, scope: 'topic', channelId: 'another-channel' },
  ])
    assert.throws(() => turn({ [topicRelayMeta]: invalid }))
})

test('a checked relay tool must be the fixed host implementation, not a renamed tool', () => {
  const [read] = chatTools(server, env, () => credential)
  const [answer] = chatTools(server, env, () => credential, undefined, 'answer')

  assert.ok(read && answer)
  assert.ok(originalChatTool(answer))
  assert.doesNotThrow(() => checkedTools([answer]))
  assert.throws(() => checkedTools([{ ...read, name: answer.name }]))
  assert.throws(() => checkedTools([{ ...answer, name: 'send_bot_topic_note' }]))
  assert.throws(() => checkedTools([{ ...answer, run: async () => 'forged' }]))
})

test('topic tools use the live host endpoint and do not accept a target or privileged decision', async (t) => {
  const requests: { name: string; arguments: unknown }[] = []

  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, `${server}/agent-sessions/${sessionId}/teams/${teamId}/mcp-tools`)
    assert.equal(init.redirect, 'error')
    assert.equal(new Headers(init.headers).get('Authorization'), `Bearer ${credential}`)
    const { method, params } = JSON.parse(String(init.body))

    assert.equal(method, 'tools/call')
    requests.push(params)

    return Response.json({
      jsonrpc: '2.0',
      id: 1,
      result: { content: [{ type: 'text', text: 'accepted' }] },
    })
  })
  const notes = toolkit('topic')
  const answers = toolkit('answer')
  const {
    send_bot_topic_note: send,
    cancel_bot_topic_question: cancel,
    request_user_decision: ask,
  } = notes
  const { answer_bot_topic_question: answer } = answers
  const note = {
    label: 'Enviar recado',
    text: 'Tudo pronto.',
    kind: 'result',
    requestKey: 'dispatch1',
  }
  const decision = {
    label: 'Pedir escolha',
    question: 'Qual opção?',
    body: 'Há duas opções.',
    category: 'preference',
  }
  const reply = { label: 'Responder pergunta', questionId, text: 'A primeira.' }

  assert.ok(send && cancel && ask && answer)
  for (const args of [
    { ...note, targetTopic: 'other' },
    { ...note, kind: 'task' },
    { ...note, text: 'x'.repeat(601) },
  ])
    assert.equal(await send(args, signal), declined)
  assert.equal(await cancel({ label: 'Cancelar', questionId, botId: 'other' }, signal), declined)
  assert.equal(await answer({ ...reply, topicId: 'other' }, signal), declined)
  assert.equal(await answer({ ...reply, questionId: 'guessed' }, signal), declined)
  for (const category of ['credential', 'integration', 'secret'])
    assert.equal(await ask({ ...decision, category }, signal), declined)
  assert.equal(await ask({ ...decision, channelId: sessionId }, signal), declined)
  assert.equal(await ask({ ...decision, options: ['only'] }, signal), declined)
  assert.deepEqual(requests, [])

  const cancelled = { label: 'Cancelar pergunta', questionId }

  assert.equal(await send(note, signal), 'accepted')
  assert.equal(await cancel(cancelled, signal), 'accepted')
  assert.equal(await ask(decision, signal), 'accepted')
  assert.equal(await answer(reply, signal), 'accepted')
  assert.deepEqual(requests, [
    { name: 'send_bot_topic_note', arguments: note },
    { name: 'cancel_bot_topic_question', arguments: cancelled },
    { name: 'request_user_decision', arguments: decision },
    { name: 'answer_bot_topic_question', arguments: reply },
  ])
})

test('a captured topic tool cannot act after its authenticated turn stops', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => {
    throw new Error('Unexpected request')
  })
  const active = turn({ [topicRelayMeta]: { version: 1, scope: 'answer' } })
  const [reply] = active.request.tools

  assert.ok(reply)
  active.cancel()
  await assert.rejects(reply.run({ label: 'Responder', questionId, text: 'Sim.' }, signal), {
    name: 'AbortError',
  })
  assert.equal(fetch.mock.callCount(), 0)
})

test('only an advertised embedded profile claims this version of topic relay', () => {
  assert.deepEqual(advertisedProfiles(), {})
  assert.deepEqual(
    advertisedProfiles({
      build: 'example',
      profiles: [
        {
          instanceId: 'example-instance',
          label: 'Example',
          card: 'other',
          kind: 'managed',
          model: 'example',
          ready: true,
          runtimeId: 'example-runtime',
        },
      ],
    }).mexericaEngine?.profiles.map(({ botTopicRelay }) => botTopicRelay),
    [1],
  )
})

test('the report names the provider of a connected key, never one typed by hand', () => {
  const profile = { label: 'Key', model: 'm', ready: true, runtimeId: 'r' }
  const reported = advertisedProfiles({
    build: 'example',
    profiles: [
      { ...profile, instanceId: 'a', card: 'openai', kind: 'card' },
      { ...profile, instanceId: 'b', card: 'other', kind: 'card' },
      { ...profile, instanceId: 'c', card: 'mexerica', kind: 'managed' },
    ],
  }).mexericaEngine?.profiles

  assert.deepEqual(
    reported?.map(({ company }) => company),
    ['openai', undefined, undefined],
  )
})
