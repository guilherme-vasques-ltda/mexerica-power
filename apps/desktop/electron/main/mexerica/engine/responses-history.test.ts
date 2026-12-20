import assert from 'node:assert/strict'
import { test } from 'node:test'

import { responsesHistory } from './responses-history.ts'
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
    { model: 'model-b' },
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
