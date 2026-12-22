import { expect, test } from 'bun:test'

import { attributionHeader, parseMessageMetadata } from '@/lib/agent/message-metadata'

const post = (extra: Record<string, unknown> = {}) => ({
  version: 1,
  sender: { type: 'agent', id: 'bot', displayName: 'Store Assistant' },
  source: 'agent.thread',
  sourceSessionId: 'bot',
  sentAt: '2026-12-21T12:00:00.000Z',
  ...extra,
})

test("a guest turn's post keeps its mark when read back; any other post has none", () => {
  expect(parseMessageMetadata(post({ guest: true }))?.guest).toBe(true)
  expect(parseMessageMetadata(post())).not.toHaveProperty('guest')
  for (const broken of [false, 'true', 1, {}])
    expect(parseMessageMetadata(post({ guest: broken }))).not.toHaveProperty('guest')
})

test("a person's post never reads as a guest Bot's", () => {
  const person = {
    ...post({ guest: true }),
    sender: { type: 'user', id: 'mate', displayName: 'Tom' },
    source: 'nuphos',
  }

  expect(parseMessageMetadata(person)?.sender.type).toBe('user')
  expect(parseMessageMetadata(person)).not.toHaveProperty('guest')
})

test('the mark changes nothing the model reads', () => {
  expect(attributionHeader('m1', post({ guest: true }))).toBe(attributionHeader('m1', post()))
})
