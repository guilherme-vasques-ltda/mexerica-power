import assert from 'node:assert/strict'
import test from 'node:test'

import {
  parseClickSeq,
  parseNotificationTarget,
} from '../../../shared/mexerica/notification-target.ts'

test('every kind is accepted with its own ids', () => {
  for (const target of [
    { kind: 'mention', messageId: 'm_1' },
    { kind: 'reply', messageId: 'abc:1.2-3' },
    { kind: 'approval', toolCallId: 'call_1' },
    { kind: 'approval', toolCallId: 'call_1', messageId: 'm1' },
    { kind: 'question', toolCallId: 'call_2', messageId: 'm1' },
    { kind: 'failure' },
    { kind: 'failure', messageId: 'm1' },
    { kind: 'failure', toolCallId: 'c1', messageId: 'm1' },
  ])
    assert.deepEqual(parseNotificationTarget(target), target)
})

test('anything else is no target', () => {
  const bad: unknown[] = [
    undefined,
    null,
    'reply',
    [],
    42,
    {},
    { kind: 'other', messageId: 'a' },
    { kind: 'mention' },
    { kind: 'mention', messageId: '' },
    { kind: 'mention', messageId: 'a'.repeat(201) },
    { kind: 'mention', messageId: 'a b' },
    { kind: 'mention', messageId: 'a/../b' },
    { kind: 'mention', messageId: 7 },
    { kind: 'approval', messageId: 'm1' },
    { kind: 'approval', toolCallId: 'c', messageId: '<x>' },
    { kind: 'reply', messageId: 'a', extra: 1 },
    { kind: 'failure', toolCallId: 'a"b' },
  ]

  for (const value of bad) assert.equal(parseNotificationTarget(value), undefined)
  assert.deepEqual(parseNotificationTarget({ kind: 'mention', messageId: 'a'.repeat(200) }), {
    kind: 'mention',
    messageId: 'a'.repeat(200),
  })
})

test('what the main process sends is what the renderer reads back', () => {
  const sent = JSON.parse(
    JSON.stringify({
      sessionId: 's',
      teamId: 't',
      target: parseNotificationTarget({ kind: 'question', toolCallId: 'c', messageId: 'm' }),
    }),
  ) as { target: unknown }

  assert.deepEqual(parseNotificationTarget(sent.target), {
    kind: 'question',
    toolCallId: 'c',
    messageId: 'm',
  })
})

test('a click order is a positive whole number, nothing else', () => {
  assert.equal(parseClickSeq(1), 1)
  assert.equal(parseClickSeq(41), 41)
  for (const bad of [0, -3, 1.5, Number.NaN, Infinity, '2', null, undefined, {}, 2 ** 60])
    assert.equal(parseClickSeq(bad), undefined)
})
