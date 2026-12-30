import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'

const calls: { method: string; route: string; body?: unknown; timeoutMs?: number }[] = []

mock.module('../agent/http.ts', {
  namedExports: {
    callJson: async (method: string, route: string, body?: unknown, timeoutMs?: number) => {
      calls.push({ method, route, body, timeoutMs })

      return method === 'GET' ? { topics: [] } : { sessionId: 'topic-1', title: '' }
    },
    teamQuery: (teamId?: string) => (teamId ? `?teamId=${encodeURIComponent(teamId)}` : ''),
  },
})

const {
  BOT_TOPICS_TIMEOUT_MS,
  BOT_TOPIC_WITH_MODEL_TIMEOUT_MS,
  answerTopicDecision,
  botTopicsChannels,
  createBotTopic,
  listBotTopics,
  setBotTopicModel,
} = await import('./bot-topics.ts')

beforeEach(() => {
  calls.length = 0
})

test('lists a Bot topics on the normal conversations route, scoped to the team', async () => {
  assert.deepEqual(await listBotTopics('team 1', 'bot/1'), { topics: [] })
  assert.deepEqual(calls, [
    {
      method: 'GET',
      route: '/agent/conversations/bot%2F1/topics?teamId=team%201',
      body: undefined,
      timeoutMs: BOT_TOPICS_TIMEOUT_MS,
    },
  ])
})

test('opens a blank topic with only the team in the body: nothing is copied', async () => {
  assert.deepEqual(await createBotTopic('team-1', 'bot-1'), { sessionId: 'topic-1', title: '' })
  assert.deepEqual(calls, [
    {
      method: 'POST',
      route: '/agent/conversations/bot-1/topics',
      body: { teamId: 'team-1' },
      timeoutMs: BOT_TOPICS_TIMEOUT_MS,
    },
  ])
})

test('a topic with a model waits long enough for the probe; its rule goes trimmed, no prompt', async () => {
  await createBotTopic('team-1', 'bot-1', {
    model: { runtimeId: 'claude-cloud', modelId: 'claude-opus-5-5' },
    instructions: '  Responda em tópicos.  ',
    prompt: 'never sent',
  } as Parameters<typeof createBotTopic>[2])
  await createBotTopic('team-1', 'bot-1', { instructions: '   ' })
  assert.deepEqual(calls, [
    {
      method: 'POST',
      route: '/agent/conversations/bot-1/topics',
      body: {
        teamId: 'team-1',
        model: { runtimeId: 'claude-cloud', modelId: 'claude-opus-5-5' },
        instructions: 'Responda em tópicos.',
      },
      timeoutMs: BOT_TOPIC_WITH_MODEL_TIMEOUT_MS,
    },
    {
      method: 'POST',
      route: '/agent/conversations/bot-1/topics',
      body: { teamId: 'team-1' },
      timeoutMs: BOT_TOPICS_TIMEOUT_MS,
    },
  ])
  assert.ok(BOT_TOPIC_WITH_MODEL_TIMEOUT_MS > 35_000, 'longer than the server model probe')
})

test('a topic started like another names only it, and a change names only the pick', async () => {
  await createBotTopic('team-1', 'bot-1', { from: 'topic-a' })
  await botTopicsChannels['agent:mexericaSetBotTopicModel'](null, 'team-1', 'bot-1', 'topic/2', {
    runtimeId: 'claude-cloud',
    modelId: 'fixture-model',
    prompt: 'never sent',
  } as Parameters<typeof setBotTopicModel>[3])
  assert.deepEqual(calls, [
    {
      method: 'POST',
      route: '/agent/conversations/bot-1/topics',
      body: { teamId: 'team-1', from: 'topic-a' },
      timeoutMs: BOT_TOPIC_WITH_MODEL_TIMEOUT_MS,
    },
    {
      method: 'PATCH',
      route: '/agent/conversations/bot-1/topics/topic%2F2',
      body: { teamId: 'team-1', model: { runtimeId: 'claude-cloud', modelId: 'fixture-model' } },
      timeoutMs: BOT_TOPIC_WITH_MODEL_TIMEOUT_MS,
    },
  ])
})

test('the IPC channels pass the team and the Bot through, in that order', async () => {
  await botTopicsChannels['agent:mexericaListBotTopics'](null, 'team-1', 'bot-1')
  await botTopicsChannels['agent:mexericaCreateBotTopic'](null, 'team-1', 'bot-1')
  assert.deepEqual(
    calls.map(({ method, route }) => [method, route]),
    [
      ['GET', '/agent/conversations/bot-1/topics?teamId=team-1'],
      ['POST', '/agent/conversations/bot-1/topics'],
    ],
  )
})

test('reads available topic results without sending a chat message', async () => {
  const messageIds = ['topic-note-' + 'a'.repeat(64)]

  await botTopicsChannels['agent:mexericaReadTopicResults'](
    null,
    'team-1',
    'bot/1',
    'main-1',
    messageIds,
  )
  assert.deepEqual(calls, [
    {
      method: 'POST',
      route: '/agent/conversations/bot%2F1/topics/results',
      body: { teamId: 'team-1', channelId: 'main-1', messageIds },
      timeoutMs: BOT_TOPICS_TIMEOUT_MS,
    },
  ])
  const { parseBotTopicResults } = await import('../../shared/mexerica/bot-topics.ts')
  const result = { messageId: messageIds[0], title: 'Prices', text: 'Quote ready.' }

  assert.deepEqual(parseBotTopicResults({ results: [result] }, messageIds), [result])
  assert.equal(parseBotTopicResults({ results: [result, result] }, messageIds), null)
  assert.equal(parseBotTopicResults({ results: [result] }, ['different-post']), null)
})

test('the app accepts only the agreed shape: anything else means the server lacks topics', async () => {
  const { botTopicOf, parseBotTopics, parseCreatedBotTopic } =
    await import('../../shared/mexerica/bot-topics.ts')

  assert.deepEqual(parseBotTopics({ topics: [{ sessionId: 't-1', title: '' }] }), {
    topics: [{ sessionId: 't-1', title: '' }],
    capabilities: [],
  })
  assert.deepEqual(
    parseBotTopics({
      topics: [],
      capabilities: ['native_model', 'prompt', 'instructions', 'model', 7],
    })?.capabilities,
    ['model', 'instructions'],
    'the built-in AI needs the connection it was proven on',
  )
  assert.deepEqual(
    parseBotTopics({
      topics: [],
      capabilities: ['model', 'native_model'],
      nativeRuntimeId: 'native-1',
    }),
    { topics: [], capabilities: ['model', 'native_model'], nativeRuntimeId: 'native-1' },
  )
  assert.deepEqual(
    parseBotTopics({ topics: [], capabilities: ['model'], nativeRuntimeId: 'native-1' }),
    { topics: [], capabilities: ['model'] },
  )
  assert.deepEqual(
    parseBotTopics({ topics: [], capabilities: ['model', 'repick_model'] })?.capabilities,
    ['model', 'repick_model'],
  )
  for (const older of [null, 'Not found', {}, { topics: null }, { conversations: [] }])
    assert.equal(parseBotTopics(older), null)
  assert.equal(parseBotTopics({ topics: [{ sessionId: 't-1' }] }), null)
  assert.equal(parseBotTopics({ topics: [{ sessionId: ' ', title: 'x' }] }), null)
  assert.deepEqual(parseCreatedBotTopic({ sessionId: 't-2', title: '' }), {
    sessionId: 't-2',
    title: '',
  })
  assert.equal(parseCreatedBotTopic({ ok: true }), null)
  assert.equal(botTopicOf({ sessionId: 't-1', botTopicOf: 'bot-1' }), 'bot-1')
  assert.equal(botTopicOf({ sessionId: 'chat-1' }), undefined)
  assert.equal(botTopicOf({ sessionId: 'chat-1', botTopicOf: '' }), undefined)
})

test('answers a topic decision on the topic session, naming the Bot, with only the answer', async () => {
  await answerTopicDecision('team 1', 'topic/2', 'call:9', 'bot-1', {
    choices: ['Ship it'],
    answeredIn: 'inbox',
  } as Parameters<typeof answerTopicDecision>[4])
  await botTopicsChannels['agent:mexericaAnswerTopicDecision'](
    null,
    'team-1',
    'topic-3',
    'call-1',
    'bot-1',
    { text: 'Later', questions: [{ choices: ['A'] }], revision: 0 },
  )
  assert.deepEqual(calls, [
    {
      method: 'POST',
      route:
        '/agent/conversations/topic%2F2/decisions/call%3A9/answer?teamId=team%201&botTopicOf=bot-1',
      body: { choices: ['Ship it'] },
      timeoutMs: BOT_TOPICS_TIMEOUT_MS,
    },
    {
      method: 'POST',
      route: '/agent/conversations/topic-3/decisions/call-1/answer?teamId=team-1&botTopicOf=bot-1',
      body: { text: 'Later', questions: [{ choices: ['A'] }], revision: 0 },
      timeoutMs: BOT_TOPICS_TIMEOUT_MS,
    },
  ])
})

test("a topic keeps only a person's decisions, each once, and a bad one never hides the list", async () => {
  const { parseBotTopics } = await import('../../shared/mexerica/bot-topics.ts')
  const ask = { id: 'd-1', category: 'preference', question: 'Which tone?', options: ['A', 'B'] }

  assert.deepEqual(
    parseBotTopics({
      topics: [
        {
          sessionId: 't-1',
          title: '',
          decisions: [
            ask,
            { ...ask, question: 'Again' },
            { id: 'd-2', category: 'approval', question: 'Publish?', multiSelect: false },
            {
              id: 'd-3',
              category: 'risk_tradeoff',
              question: 'Two things',
              questions: [{ question: 'Speed?', options: ['Fast'] }, { question: 'Why?' }],
            },
            { id: 'd-4', category: 'tool-approval', question: 'Run rm?' },
            { id: 'd-5', category: 'credential', question: 'API key?' },
            { id: 'd-6', category: 'preference', question: 'Bad', options: [1] },
            { id: 'd-7', category: 'approval', question: 'Bad', questions: [{}] },
            { id: '', category: 'approval', question: 'No id' },
            'junk',
          ],
        },
        { sessionId: 't-2', title: 'B', decisions: 'junk' },
      ],
    }),
    {
      topics: [
        {
          sessionId: 't-1',
          title: '',
          decisions: [
            ask,
            { id: 'd-2', category: 'approval', question: 'Publish?', multiSelect: false },
            {
              id: 'd-3',
              category: 'risk_tradeoff',
              question: 'Two things',
              questions: [{ question: 'Speed?', options: ['Fast'] }, { question: 'Why?' }],
            },
          ],
        },
        { sessionId: 't-2', title: 'B' },
      ],
      capabilities: [],
    },
  )
})
