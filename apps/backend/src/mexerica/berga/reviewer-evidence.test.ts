import { expect, test } from 'bun:test'

import { confirmTopicPromptModel } from '@/mexerica/bot-topics/model'

import { runtimeReviewer } from './reviewer-evidence'

const pick = { modelId: 'reviewer-b', runtimeId: 'computer-b' }
const usage = (model: string, outputTokens = 5) => ({
  model,
  token_count: { outputTokens },
})
const result = (...modelUsage: ReturnType<typeof usage>[]) => ({
  stopReason: 'end_turn',
  quota: { model_usage: modelUsage },
})

test('only a completed runtime turn with explicit use of the requested reviewer confirms it', () => {
  expect(runtimeReviewer(result(usage('reviewer-b')), pick)).toBe('reviewer-b')
  expect(runtimeReviewer(result(usage('alias')), pick)).toBeUndefined()
  expect(runtimeReviewer(result(usage('reviewer-b'), usage('other')), pick)).toBeUndefined()
  expect(runtimeReviewer(result(usage('reviewer-b', 0)), pick)).toBeUndefined()
  expect(
    runtimeReviewer({ ...result(usage('reviewer-b')), stopReason: 'cancelled' }, pick),
  ).toBeUndefined()
  expect(runtimeReviewer({ stopReason: 'end_turn', model: 'reviewer-b' }, pick)).toBeUndefined()
})

test('an old runtime cannot send a strict review even if its live session reports the chosen model', async () => {
  let reads = 0
  const client = {
    getSessionConfigOptions: async () => {
      reads += 1

      return {}
    },
    setSessionConfigOption: async () => ({}),
  }

  await expect(
    confirmTopicPromptModel(client, 'session', { teamId: 'team', userId: 'owner' }, pick, {
      strict: true,
      restore: async () => ({}),
    }),
  ).rejects.toThrow('needs an update')
  expect(reads).toBe(0)
})
