import assert from 'node:assert/strict'
import { test } from 'node:test'

import { responsesHistory, turnHistory } from './responses-history.ts'
import { turnUsage } from './responses-turn-usage.ts'

const request = {
  account: 'fixture-account-a',
  revision: 'first-key',
  conversation: 'shared-conversation-name',
  model: 'model-a',
  baseUrl: 'https://example.invalid',
  systemPrompt: 'Use the permitted actions.',
  tools: [],
  access: { team: 'team-a', chat: 'chat-a' },
}

test('Responses history and cache affinity only resume for the same authorized scope', () => {
  const first = responsesHistory(request)
  const previous = {
    ...first,
    messages: ['a decision'],
    checkpoint: { opaque: 'checkpoint' },
  }

  assert.equal(responsesHistory(request, previous), previous)
  for (const change of [
    { account: 'fixture-account-b' },
    { revision: 'replacement-key' },
    { conversation: 'other-conversation' },
    { baseUrl: 'https://different.invalid' },
    { systemPrompt: 'Permissions changed.' },
    { tools: [{ name: 'demo', description: 'Demo', parameters: {} }] },
    { access: { team: 'team-b', chat: 'chat-a' } },
    { access: { team: 'team-a', chat: 'chat-b' } },
  ]) {
    const other = responsesHistory({ ...request, ...change }, previous)

    assert.notEqual(other.key, previous.key)
    assert.deepEqual(other.messages, [])
    assert.equal(other.checkpoint, undefined)
  }
})

test('model-only changes preserve the original prints, not the old checkpoint or cache key', () => {
  const transcript = [
    { role: 'user', content: [{ type: 'image', data: 'Zml4dHVyZQ==', mimeType: 'image/png' }] },
  ]
  const first = {
    ...responsesHistory(request),
    messages: transcript,
    checkpoint: { opaque: 'first' },
  }
  const text = responsesHistory({ ...request, model: 'text-only' }, first)
  const vision = responsesHistory(request, text)

  for (const history of [text, vision]) {
    assert.equal(history.messages, transcript)
    assert.equal(history.checkpoint, undefined)
  }
  assert.equal(new Set([first.key, text.key, vision.key]).size, 3)
})

test('turn accounting sums each Responses operation without treating missing fields as zero', () => {
  const first = {
    inputTokens: 4000,
    outputTokens: 25,
    totalTokens: 4025,
    cacheReadTokens: 3072,
    cacheWriteTokens: null,
  }
  const second = {
    inputTokens: 5000,
    outputTokens: 75,
    totalTokens: 5075,
    cacheReadTokens: 0,
    cacheWriteTokens: 1024,
  }

  assert.deepEqual(turnUsage([first, second]), {
    inputTokens: 5928,
    outputTokens: 100,
    totalTokens: 9100,
    cachedReadTokens: 3072,
  })
  assert.equal(turnUsage([]), undefined)
})

test('an attachment turn keeps an earlier text-only checkpoint, never a checkpoint from the media response', () => {
  const createTurn = {
    conversation: request.conversation,
    prompt: 'Read this page',
    text: () => {},
  }
  const profile = {
    account: request.account,
    binding: { revision: request.revision },
    connection: {
      protocol: 'openai-responses',
      model: request.model,
      baseUrl: request.baseUrl,
    },
    session: { histories: new Map() },
  }
  const previous = turnHistory(profile, createTurn, [])
  const priorCheckpoint = { item: 'text-only' }

  previous.finish({ history: ['plain chat'], checkpoint: priorCheckpoint })
  const withMedia = turnHistory(
    profile,
    { ...createTurn, attachments: { version: 1, receipt: 'fixture', turnId: 'turn' } },
    [],
  )

  assert.equal(withMedia.launch.responses?.checkpoint, priorCheckpoint)
  withMedia.finish({ history: ['answer about attachments'], checkpoint: { item: 'media' } })
  const next = turnHistory(profile, createTurn, [])

  assert.deepEqual(next.launch.history, ['answer about attachments'])
  assert.equal(next.launch.responses?.checkpoint, priorCheckpoint)
})
