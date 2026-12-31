// Commenting on a task: one comment for each operation, nothing else written, and what is concluded
// when the answer does not come back.
import { describe, expect, test } from 'bun:test'

import { contextOf, inboxOf } from '../list'
import { GRACE_MS, POST_MS, STALE_MS } from '../replies'
import { resolveReply } from '../reply-resolve'
import { inboxReplies } from '../reply-store'
import { inboxAccounts } from '../store'

import { comment, fakeTask, ME } from './fake-asana.fixture'
import {
  asana,
  check,
  deps,
  held,
  now,
  operation,
  owner,
  pass,
  posts,
  send,
  signIn,
  task,
  useReplySuite,
} from './reply-suite.fixture'

const testUri = process.env.TEST_MONGODB_URI

describe.skipIf(!testUri)('personal Inbox: commenting on Asana', () => {
  useReplySuite(testUri)

  test('posts one comment in plain text and keeps the operation without it', async () => {
    const { accountId, key } = await task()
    const text = 'Frase que ninguém guarda <b>@todos</b>'

    expect((await send({ accountId, key, text })).state).toBe('sent')
    const [post] = asana.posts()

    expect(post!.url.pathname).toBe('/api/1.0/tasks/11/stories')
    expect(JSON.parse(post!.init.body as string)).toEqual({ data: { text } })
    expect(JSON.stringify(await inboxReplies().find().toArray())).not.toContain('ninguém guarda')
    const context = await contextOf(owner, accountId, key, deps())

    expect(context.entries.map((entry) => entry.text)).toEqual([text])
    expect(context.reply).toMatchObject({ as: 'ana@example.test', allowed: true })
    expect((await inboxOf(owner, deps())).items[0]!.reasons).toEqual(['assigned'])
  })

  test('aceite: clique duplo', async () => {
    const { accountId, key } = await task()
    const operationId = operation()
    const slow = held('POST', '/stories')
    const first = send({ accountId, key, operationId }, slow.deps)

    await slow.arrived
    expect(await send({ accountId, key, operationId })).toEqual({ operationId, state: 'sending' })
    await expect(send({ accountId, key })).rejects.toMatchObject({
      code: 'personal_inbox_reply_busy',
    })
    slow.release()
    expect((await first).state).toBe('sent')
    expect((await send({ accountId, key, operationId })).state).toBe('sent')
    expect(posts()).toBe(1)
  })

  test('aceite: timeout antes de persistir', async () => {
    const { accountId, key } = await task()
    const operationId = operation()

    asana.posting = 'network'
    expect((await send({ accountId, key, operationId })).state).toBe('unknown')
    expect((await check(operationId)).state).toBe('unknown')
    pass(GRACE_MS)
    expect(await check(operationId)).toMatchObject({ state: 'failed', reason: 'not_found' })
    asana.posting = undefined
    expect((await send({ accountId, key })).state).toBe('sent')
    expect(asana.stories.get('11')).toHaveLength(1)
  })

  test('aceite: timeout depois de persistir', async () => {
    const { accountId, key } = await task()
    const operationId = operation()

    asana.posting = 'lost'
    expect((await send({ accountId, key, operationId })).state).toBe('unknown')
    await expect(send({ accountId, key })).rejects.toMatchObject({
      code: 'personal_inbox_reply_busy',
    })
    pass(GRACE_MS)
    expect((await check(operationId)).state).toBe('sent')
    expect(posts()).toBe(1)
    const look = asana.calls.at(-1)!.url.searchParams

    expect(look.get('resource_subtype')).toBe('comment_added')
    expect(Date.parse(look.get('created_after')!)).toBeLessThan(now() - GRACE_MS)
  })

  test('an error of Asana’s side after the post stays unknown', async () => {
    const { accountId, key } = await task()

    asana.failures.set('/tasks/11/stories?', { status: 200, body: '{"data":[]}' })
    asana.failures.set('/tasks/11/stories', { status: 503 })
    expect((await send({ accountId, key })).state).toBe('unknown')
  })

  test('the same text written before the send does not count as sent', async () => {
    const { accountId, key } = await task()

    await send({ accountId, key })
    pass(60_000)
    const operationId = operation()

    asana.posting = 'network'
    await send({ accountId, key, operationId })
    pass(GRACE_MS)
    expect(await check(operationId)).toMatchObject({ state: 'failed', reason: 'not_found' })
  })

  test('a link Asana gives back rewritten leaves the comment unconfirmed', async () => {
    const { accountId, key } = await task()
    const operationId = operation()

    asana.posting = 'lost'
    await send({ accountId, key, operationId, text: 'Ver https://app.asana.com/0/0/11' })
    asana.stories.get('11')![0]!.text = 'Ver Tarefa 11'
    for (const wait of [GRACE_MS, 60 * 60_000]) {
      pass(wait)
      expect((await check(operationId)).state).toBe('unknown')
    }
    const looks = asana.calls.filter(({ url }) => url.searchParams.has('created_after'))

    expect(new Set(looks.map(({ url }) => url.searchParams.get('created_after'))).size).toBe(1)
    expect(posts()).toBe(1)
  })

  test('a comment of theirs made straight in Asana leaves it unconfirmed', async () => {
    const { accountId, key } = await task()
    const operationId = operation()

    asana.posting = 'network'
    await send({ accountId, key, operationId })
    pass(30_000)
    asana.stories.set('11', [
      comment('2001', new Date(now()).toISOString(), { created_by: { gid: ME, name: 'Ana' } }),
    ])
    pass(GRACE_MS)

    expect((await check(operationId)).state).toBe('unknown')
    expect((await inboxReplies().findOne({ operationId }))!.scannedTo).toBeUndefined()
  })

  for (const [choice, sent, settled] of [
    ['Está lá', true, { state: 'sent' }],
    ['Não está lá', false, { state: 'failed', reason: 'not_found' }],
  ] as const) {
    test(`“${choice}” settles a comment Asana leaves unconfirmed`, async () => {
      const { accountId, key } = await task()
      const operationId = operation()

      asana.posting = 'lost'
      await send({ accountId, key, operationId, text: 'Ver https://app.asana.com/0/0/11' })
      asana.stories.get('11')![0]!.text = 'Ver Tarefa 11'
      await expect(resolveReply(owner, operationId, sent, deps())).rejects.toMatchObject({
        code: 'personal_inbox_reply_unsettled',
      })
      pass(POST_MS)
      expect(await check(operationId)).toMatchObject({ state: 'unknown', canResolve: true })
      expect(await resolveReply(owner, operationId, sent, deps())).toMatchObject(settled)
      expect(posts()).toBe(1)
      asana.posting = undefined
      expect((await send({ accountId, key })).state).toBe('sent')
    })
  }

  test('a comment already tied to another operation never proves this one', async () => {
    const { accountId, key } = await task()

    await send({ accountId, key })
    expect((await inboxReplies().findOne({}))!.message).toBe(asana.stories.get('11')![0]!.gid)
    const operationId = operation()

    asana.posting = 'network'
    await send({ accountId, key, operationId })

    expect((await check(operationId)).state).toBe('unknown')
  })

  test('a task that cannot be read before posting is unreachable, and nothing is sent', async () => {
    const { accountId, key } = await task()

    asana.failures.set('/api/1.0/tasks/11?', { status: 500 })

    expect(await send({ accountId, key })).toMatchObject({
      state: 'failed',
      reason: 'unreachable',
    })
    expect(posts()).toBe(0)
  })

  test('a send given up on while the task was being read posts nothing', async () => {
    const { accountId, key } = await task()
    const operationId = operation()
    const slow = held('GET', '/api/1.0/tasks/11?')
    const sending = send({ accountId, key, operationId }, slow.deps)

    await slow.arrived
    pass(STALE_MS)
    await check(operationId)
    slow.release()
    await sending

    expect(posts()).toBe(0)
  })

  test('aceite: conta trocada', async () => {
    const { accountId, key } = await task()
    const slow = held('GET', '/api/1.0/tasks/11?')
    const sending = send({ accountId, key }, slow.deps)

    await slow.arrived
    await signIn({ accountId })
    slow.release()
    expect(await sending).toMatchObject({ state: 'failed', reason: 'changed' })
    expect(posts()).toBe(0)
  })

  test('aceite: só leitura, sem permissão', async () => {
    const { accountId, asked } = await signIn({})

    expect(asked).not.toContain('stories:write')
    const key = `${accountId}:1:11`

    await expect(send({ accountId, key })).rejects.toMatchObject({
      code: 'personal_inbox_reply_not_allowed',
    })
    expect((await contextOf(owner, accountId, key, deps())).reply).toMatchObject({
      allowed: false,
    })
    expect(posts()).toBe(0)
    expect((await signIn({ accountId, write: true })).asked).toContain('stories:write')
    // Signing in again, only to read, asks for the write already granted and keeps it.
    expect((await signIn({ accountId })).asked).toContain('stories:write')
    expect((await inboxOf(owner, deps())).accounts[0]!.canReply).toBe(true)
  })

  test('aceite: só leitura, tarefa que não aceita comentário', async () => {
    const { accountId, key } = await task()

    asana.failures.set('/tasks/11/stories', { status: 403 })
    expect(await send({ accountId, key })).toMatchObject({ state: 'failed', reason: 'access' })
    expect(asana.stories.get('11')).toBeUndefined()
  })

  test('aceite: tarefa revogada', async () => {
    const { accountId, key } = await task()

    asana.tasks.set('1', [fakeTask('11', { assignee: { gid: '901' } })])
    expect(await send({ accountId, key })).toMatchObject({ state: 'failed', reason: 'changed' })
    asana.tasks.set('1', [])
    expect(await send({ accountId, key })).toMatchObject({ state: 'failed', reason: 'access' })
    expect(posts()).toBe(0)
  })

  test('aceite: situação da tarefa igual antes e depois', async () => {
    const { accountId, key } = await task()
    const before = structuredClone(asana.tasks.get('1'))

    await inboxOf(owner, deps())
    expect((await send({ accountId, key })).state).toBe('sent')

    expect(asana.tasks.get('1')).toEqual(before)
    expect(before![0]).toMatchObject({ assignee: { gid: ME } })
    const written = asana.calls.filter(
      ({ url, init }) => url.pathname.startsWith('/api/') && (init.method ?? 'GET') !== 'GET',
    )

    expect(written.map(({ url, init }) => `${init.method} ${url.pathname}`)).toEqual([
      'POST /api/1.0/tasks/11/stories',
    ])
  })
})
