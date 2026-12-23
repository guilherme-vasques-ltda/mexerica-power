import { expect, test } from 'bun:test'

import { TURN_PAUSE_SENDER, pauseActorOf } from './actor'

import type { PendingUserMessage } from '@/lib/agent/pending-messages'

const message = (actorUserId: string | undefined, metadata?: unknown) =>
  ({
    id: 'm',
    renderedText: 'x',
    source: 'agent.resource',
    actorUserId,
    metadata,
  }) as PendingUserMessage
const note = (actor: string) =>
  message(actor, { sender: { type: 'system', id: TURN_PAUSE_SENDER } })

test('a batch of pause notes of one person runs as that person', () => {
  expect(pauseActorOf([note('u2')])).toBe('u2')
  expect(pauseActorOf([note('u2'), note('u2')])).toBe('u2')
})

test('any other message, mixed batch or stored message without a sender runs as the owner', () => {
  expect(pauseActorOf([])).toBeUndefined()
  expect(pauseActorOf([message('u2', { sender: { type: 'system', id: 'other' } })])).toBeUndefined()
  expect(
    pauseActorOf([note('u2'), message('u2', { sender: { type: 'user', id: 'u2' } })]),
  ).toBeUndefined()
  expect(pauseActorOf([note('u2'), note('u3')])).toBeUndefined()
  expect(pauseActorOf([message('u2', {})])).toBeUndefined()
  expect(pauseActorOf([message('u2')])).toBeUndefined()
  expect(pauseActorOf([note('')])).toBeUndefined()
})
