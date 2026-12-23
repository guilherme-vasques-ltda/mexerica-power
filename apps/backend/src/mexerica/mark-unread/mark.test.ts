import { describe, expect, test } from 'bun:test'

import { noNewerMark, unreadMarkField, unreadMarkState } from './mark'

const conversation = {
  userId: 'owner',
  mexericaUnreadMark: { version: 2, seq: 5, messageId: 'reply' },
  mexericaMemberUnreadMarks: { member: { version: 7, seq: 3 } },
}

describe('the unread mark', () => {
  test('sends the reply only while the conversation is unread from it', () => {
    expect(unreadMarkState(conversation, 'owner', 4)).toEqual({
      readMarkVersion: 2,
      unreadFromMessageId: 'reply',
    })
    expect(unreadMarkState(conversation, 'owner', 5)).toEqual({ readMarkVersion: 2 })
  })

  test('is each person’s own', () => {
    expect(unreadMarkState(conversation, 'member', 0)).toEqual({ readMarkVersion: 7 })
    expect(unreadMarkState(conversation, 'someone-else', 0)).toEqual({})
    expect(unreadMarkField(conversation, 'member')).toBe('mexericaMemberUnreadMarks.member')
  })

  test('a conversation never marked looks to every app as it did before', () => {
    expect(unreadMarkState({ userId: 'owner' }, 'owner', 0)).toEqual({})
  })

  test('a read matches a missing mark or one it knew of', () => {
    expect(noNewerMark('mexericaUnreadMark', 0)).toEqual({
      'mexericaUnreadMark.version': { $not: { $gt: 0 } },
    })
  })
})
