import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createPostDrafts, postRow, postsOf, shownDraft } from './postDrafts.ts'

import type { TestContext } from 'node:test'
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

const mocked = (t: TestContext) =>
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })

test('a posted draft stays until the chat shows its post, however slow the read is', (t) => {
  mocked(t)
  const drafts = createPostDrafts()

  drafts.apply({ ...at, from: 0, text: 'Olá', whole: true })
  const early = Date.now()

  t.mock.timers.tick(60_000)
  assert.equal(drafts.of('chat').length, 1, 'while its post is on the way out')
  drafts.apply({ ...at, end: 'posted' })
  drafts.apply({ type: 'stream-over', streamId: 's', ended: true })
  t.mock.timers.tick(60_000)
  drafts.read('chat', early, [], 'bot')
  assert.equal(drafts.of('chat').length, 1, 'a read that began before the post says nothing')
  drafts.read('chat', Date.now(), [post('new', 'Olá')], 'bot')
  assert.equal(drafts.of('chat').length, 1, 'its row is handed to the post as the chat draws it')
  assert.equal(postRow('new'), 'post-draft:a')
  drafts.read('chat', Date.now(), [], 'bot')
  assert.deepEqual(drafts.of('chat'), [], 'a later read without it: there is no such post')
})

test('a cut connection: half a draft goes soon, a whole one when the chat has no post of it', (t) => {
  mocked(t)
  const drafts = createPostDrafts()
  const cut = () => drafts.apply({ type: 'stream-over', streamId: 's', ended: false })

  drafts.apply({ ...at, from: 0, text: 'Olá' })
  cut()
  t.mock.timers.tick(3_000)
  drafts.apply({ ...at, from: 0, text: 'Olá, ' })
  t.mock.timers.tick(3_000)
  assert.equal(drafts.of('chat').length, 1, 'taken up again')
  cut()
  t.mock.timers.tick(4_000)
  assert.deepEqual(drafts.of('chat'), [])

  drafts.apply({ ...at, from: 0, text: 'Olá', whole: true })
  cut()
  drafts.read('chat', Date.now(), [], 'bot')
  t.mock.timers.tick(3_000)
  drafts.read('chat', Date.now(), [], 'bot')
  assert.equal(drafts.of('chat').length, 1, 'its post may still be going out')
  t.mock.timers.tick(2_000)
  drafts.read('chat', Date.now(), [], 'bot')
  assert.deepEqual(drafts.of('chat'), [])
})

test('a draft becomes the Bot post that came after it began, never an older one or a person’s', () => {
  const drafts = createPostDrafts()

  drafts.read('chat', 0, [post('me', 'Ok?', 'owner')])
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
