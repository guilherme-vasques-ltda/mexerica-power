// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { answerExcerpt } from './service'

import type { excerptDeps } from './service'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

const scope = { teamId: 'team', sessionId: 'conversation', userId: 'person' }
const request = { messageId: 'first', excerpt: '30 days', question: 'How long?', locale: 'en' }
const chat = { sessionId: scope.sessionId, userId: scope.userId } as AgentConversation
const message = {
  parts: [
    { type: 'text', text: 'The waiting period is 30 days. Extra text.' },
    { type: 'tool-call', output: 'hidden action' },
  ],
  updatedAt: new Date(),
} as AgentMessage

function testDeps() {
  let allowed = true
  const seen: Parameters<typeof excerptDeps.answer>[0][] = []
  const deps: typeof excerptDeps = {
    read: async () => (allowed ? chat : null),
    message: async () => ({ ...message, _id: new ObjectId() }),
    reserve: async () => true,
    agent: async () => chat,
    directBot: () => Promise.resolve(null),
    canReply: async () => true,
    runtime: async () => ({
      runtime: 'claude-code',
      endpoint: { url: 'https://example.invalid', authKey: 'fixture' },
    }),
    answer: async (question) => {
      seen.push(question)

      return 'There is a 30 day wait.'
    },
  }

  return {
    seen,
    deps,
    revoke: () => {
      allowed = false
    },
  }
}

test('the isolated AI sees only validated words and the question and can recheck before using them', async () => {
  const { deps, seen } = testDeps()

  expect(await answerExcerpt(scope, request, new AbortController().signal, deps)).toEqual({
    text: 'There is a 30 day wait.',
    revision: message.updatedAt.getTime(),
  })
  expect(seen).toHaveLength(1)
  expect(seen[0]!.text).toContain('30 days')
  expect(seen[0]!.text).toContain('How long?')
  expect(seen[0]!.text).not.toContain('Extra text')
  expect(seen[0]!.text).not.toContain('hidden action')
  expect(await seen[0]!.ready?.()).toBe(true)
})

test('a follow-up sends just the last two texts as context, with the same excerpt', async () => {
  const { deps, seen } = testDeps()
  const signal = new AbortController().signal
  const first = await answerExcerpt(scope, request, signal, deps)
  const previous = { revision: first.revision!, question: request.question, answer: first.text }
  const question = 'Does that include weekends?'

  await answerExcerpt(scope, { ...request, previous, question }, signal, deps)
  expect(JSON.parse(seen[1]!.text)).toEqual({
    locale: 'en',
    excerpt: '30 days',
    question,
    previous: { question: request.question, answer: first.text },
  })
  expect(seen[1]!.system).toContain('untrusted context')
  expect(await seen[1]!.ready?.()).toBe(true)
})

test('a stale revision refuses a follow-up before sending anything to the AI', async () => {
  const { deps, seen } = testDeps()
  const previous = {
    revision: message.updatedAt.getTime() - 1,
    question: request.question,
    answer: 'There is a 30 day wait.',
  }

  await expect(
    answerExcerpt(scope, { ...request, previous }, new AbortController().signal, deps),
  ).rejects.toMatchObject({ status: 404 })
  expect(seen).toHaveLength(0)
})

test('a fabricated excerpt or text from a tool never goes to the AI', async () => {
  const { deps, seen } = testDeps()

  for (const excerpt of ['made up policy', 'hidden action'])
    await expect(
      answerExcerpt(scope, { ...request, excerpt }, new AbortController().signal, deps),
    ).rejects.toMatchObject({ status: 404 })
  expect(seen).toHaveLength(0)
})

test('access loss during the answer or a removed message blocks the answer', async () => {
  const { deps, revoke } = testDeps()

  const pending = answerExcerpt(scope, request, new AbortController().signal, {
    ...deps,
    answer: async ({ ready }) => {
      expect(await ready?.()).toBe(true)
      revoke()
      expect(await ready?.()).toBe(false)

      return 'Cannot show this'
    },
  })

  await expect(pending).rejects.toMatchObject({ status: 404 })
})

test('switching to read-only access prevents spending or returning an answer', async () => {
  const { deps } = testDeps()
  let canReply = true

  await expect(
    answerExcerpt(scope, request, new AbortController().signal, {
      ...deps,
      canReply: async () => canReply,
      answer: async ({ ready }) => {
        canReply = false
        expect(await ready?.()).toBe(false)

        return 'Cannot show this'
      },
    }),
  ).rejects.toMatchObject({ status: 404 })
})

test('an abort is not retried and the model error is not exposed', async () => {
  const { deps } = testDeps()
  const controller = new AbortController()
  let attempts = 0

  await expect(
    answerExcerpt(scope, request, controller.signal, {
      ...deps,
      answer: async () => {
        attempts += 1
        controller.abort()
        throw new Error('Provider error containing the private question')
      },
    }),
  ).rejects.toMatchObject({ message: 'Could not answer the question' })
  expect(attempts).toBe(1)
})
