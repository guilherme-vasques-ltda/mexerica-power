import assert from 'node:assert/strict'
import { test } from 'node:test'

import { sendingPost, sendKey } from './sendingPosts.ts'

import type { ChannelBotMention } from '../../api/mention-types'
import type { UserInfo } from '../../types'

const cite = (mode: ChannelBotMention['mode']): ChannelBotMention[] => [
  { id: 'pesquisa', displayName: 'Pesquisa', start: 0, end: 9, mode },
]

test('a resend as it was keeps its key; another chip mode or place is a new post', () => {
  const key = sendKey('@Pesquisa ok', [], undefined, undefined, cite('reference'))

  assert.equal(sendKey('@Pesquisa ok', [], undefined, undefined, cite('reference')), key)
  assert.notEqual(sendKey('@Pesquisa ok', [], undefined, undefined, cite('wake')), key)
  assert.notEqual(sendKey('@Pesquisa ok', [], undefined, undefined, undefined), key)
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
