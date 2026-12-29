import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createPostDrafts, postsOf, shownDraft } from './postDrafts.ts'

import type { AgentPersistedMessage } from '../../api/agent-types'

const at = { type: 'post-draft', streamId: 's', id: 'a', channelId: 'chat' } as const
const post = (id: string, text: string, sender = 'bot') =>
  ({
    id,
    role: 'user',
    parts: [{ type: 'text', text }],
    metadata: { sender: { id: sender } },
  }) as unknown as AgentPersistedMessage

test('a draft grows, and a mask that changes sent text rewrites it', () => {
  const drafts = createPostDrafts()

  drafts.apply({ ...at, from: 0, text: 'Olá, ' })
  drafts.apply({ ...at, from: 5, text: 'tudo ' })
  assert.equal(drafts.of('chat')[0]?.text, 'Olá, tudo ')
  drafts.apply({ ...at, from: 0, text: 'Oi' })
  assert.equal(drafts.of('chat')[0]?.text, 'Oi')
  assert.deepEqual(drafts.of('other'), [])
  drafts.apply({ ...at, from: 9, text: 'x' })
  assert.deepEqual(drafts.of('chat'), [])
})

test('a dropped draft goes at once, and so does one whose turn ended', () => {
  const drafts = createPostDrafts()

  drafts.apply({ ...at, from: 0, text: 'Olá' })
  drafts.apply({ ...at, end: 'dropped' })
  assert.deepEqual(drafts.of('chat'), [])
  drafts.apply({ ...at, from: 0, text: 'Olá' })
  drafts.apply({ type: 'stream-over', streamId: 's', ended: true })
  assert.deepEqual(drafts.of('chat'), [])
})

test('a posted draft waits for its message, and a lost one for the connection, but not for good', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const drafts = createPostDrafts()

  drafts.apply({ ...at, from: 0, text: 'Olá' })
  drafts.apply({ type: 'stream-over', streamId: 's', ended: false })
  t.mock.timers.tick(3_000)
  drafts.apply({ ...at, from: 0, text: 'Olá' })
  t.mock.timers.tick(3_000)
  assert.equal(drafts.of('chat').length, 1)
  drafts.apply({ ...at, end: 'posted' })
  drafts.apply({ type: 'stream-over', streamId: 's', ended: true })
  assert.equal(drafts.of('chat').length, 1)
  t.mock.timers.tick(10_000)
  assert.deepEqual(drafts.of('chat'), [])
})

test('a draft becomes the Bot post that came after it began, never an older one or a person’s', () => {
  const drafts = createPostDrafts()

  drafts.heard('chat', 'me')
  drafts.apply({ ...at, from: 0, text: 'Ok' })
  const stored = [post('old', 'Ok, feito'), post('me', 'Ok?', 'owner'), post('mine', 'Ok', 'owner')]

  assert.equal(postsOf(drafts.of('chat'), stored, 'bot').size, 0)
  assert.deepEqual(
    [...postsOf(drafts.of('chat'), [...stored, post('new', 'Ok, feito')], 'bot')],
    [['a', 'new']],
  )
})

test('a block drawn from its whole source waits for its end; plain code does not', () => {
  assert.equal(shownDraft('Veja:\n```mexerica-ui\n{"a"'), 'Veja:')
  assert.equal(
    shownDraft('Veja:\n```mexerica-ui\n{}\n```\nfim'),
    'Veja:\n```mexerica-ui\n{}\n```\nfim',
  )
  assert.equal(shownDraft('Veja:\n```ts\nlet a'), 'Veja:\n```ts\nlet a')
})
