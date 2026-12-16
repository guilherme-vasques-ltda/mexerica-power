import assert from 'node:assert/strict'
import { test } from 'node:test'

import { sendingPost, sendKey, stillSending } from './sendingPosts.ts'

import type { ChannelBotMention } from '../../api/mention-types'
import type { UserInfo } from '../../types'

const user = { id: 'u1', name: 'Mei', username: 'mei', avatarURL: '' } as UserInfo

test('a sent post shows at once as the viewer’s own text', () => {
  const post = sendingPost('p1', 'hello', user)

  assert.equal(post.id, 'p1')
  assert.deepEqual(post.parts, [{ type: 'text', text: 'hello' }])
  assert.equal(post.metadata?.sender.id, 'u1')
  assert.equal(post.metadata?.sender.displayName, 'Mei')
})

test('a post leaves the sending list once the channel returns it', () => {
  const a = sendingPost('a', 'one', user)
  const b = sendingPost('b', 'two', user)
  const sending = [a, b]

  assert.equal(stillSending([], sending), sending)
  assert.deepEqual(stillSending([{ ...a, createdAt: 'now' }], sending), [b])
})

test('a post with files shows their uploading card, with or without words', () => {
  const card = { type: 'transfer-upload', groupId: '', status: 'uploading', files: [] }

  assert.deepEqual(sendingPost('p2', '', user, card).parts, [card])
  assert.deepEqual(sendingPost('p3', 'look', user, card).parts, [
    { type: 'text', text: 'look' },
    card,
  ])
})

const cite = (mode: ChannelBotMention['mode']): ChannelBotMention[] => [
  { id: 'pesquisa', displayName: 'Pesquisa', start: 0, end: 9, mode },
]

test('a resend as it was keeps its key; another chip mode or place is a new post', () => {
  const key = sendKey('@Pesquisa ok', [], undefined, undefined, cite('reference'))

  assert.equal(sendKey('@Pesquisa ok', [], undefined, undefined, cite('reference')), key)
  assert.notEqual(sendKey('@Pesquisa ok', [], undefined, undefined, cite('wake')), key)
  assert.notEqual(sendKey('@Pesquisa ok', [], undefined, undefined, undefined), key)
  const moved = cite('reference').map((chip) => ({ ...chip, start: 1, end: 10 }))

  assert.notEqual(sendKey('@Pesquisa ok', [], undefined, undefined, moved), key)
  assert.notEqual(sendKey('@Pesquisa ok', [], { id: 'r', authorName: 'A', text: 't' }, [], []), key)
  // Words that join differently are different posts too.
  assert.notEqual(sendKey('a\nb', [], undefined, [], []), sendKey('a', ['b'], undefined, [], []))
})

test('a post on its way shows its Bot chips as the stored one will', () => {
  const user = { id: 'u1', name: 'Ana', email: 'ana@example.test' } as UserInfo
  const post = sendingPost('m1', '@Pesquisa ok', user, undefined, [], undefined, cite('reference'))

  assert.deepEqual(post.metadata?.botMentions, cite('reference'))
  assert.equal(sendingPost('m2', 'hi', user).metadata?.botMentions, undefined)
})
