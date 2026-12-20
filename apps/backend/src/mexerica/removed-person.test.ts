import { expect, test } from 'bun:test'

import { parseMessageMetadata } from '@/lib/agent/message-metadata'

import { REMOVED_PERSON_NAME } from './removed-person'

const removed = { type: 'user', id: 'u1', displayName: REMOVED_PERSON_NAME, removed: true }
const base = { version: 1, source: 'nuphos', sentAt: '2026-12-19T10:00:00Z' }

test('the removed mark reaches clients on the sender, the agent token and a channel post', () => {
  expect(parseMessageMetadata({ ...base, sender: removed })?.sender).toEqual(removed as never)
  expect(
    parseMessageMetadata({
      ...base,
      sender: {
        type: 'agent',
        id: 't1',
        displayName: 'Bot',
        onBehalfOf: { id: 'u1', displayName: REMOVED_PERSON_NAME, removed: true },
      },
    })?.sender.onBehalfOf,
  ).toEqual({ id: 'u1', displayName: REMOVED_PERSON_NAME, removed: true })
  expect(
    parseMessageMetadata({
      ...base,
      source: 'agent.resource',
      sender: { type: 'system', id: 'channel:c1', displayName: 'geral' },
      channelPost: { id: 'p1', text: 'oi', more: 0, sender: removed },
    })?.channelPost?.sender,
  ).toEqual(removed as never)
})

test('only a literal true marks a person removed', () => {
  for (const value of ['true', 1, false, null])
    expect(
      parseMessageMetadata({ ...base, sender: { ...removed, removed: value } })?.sender.removed,
    ).toBeUndefined()
})
