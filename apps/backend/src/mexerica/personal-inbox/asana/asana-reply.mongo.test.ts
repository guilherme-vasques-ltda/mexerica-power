// Commenting on a task: one comment for each operation, nothing else written, and what is concluded
// when the answer does not come back.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { completeSignIn, finishCallback, startSignIn } from '../flow'
import { contextOf, inboxOf } from '../list'
import { registerInboxProvider } from '../providers'
import { checkReply, GRACE_MS, sendReply } from '../replies'
import { inboxReplies, repliesReady } from '../reply-store'
import { inboxAccounts, inboxMarks, inboxPending, ready } from '../store'

import { fakeAsana, fakeTask, ME } from './fake-asana.fixture'
import { APP, configure } from './harness.fixture'
import { forgetAll } from './memory'
import { asanaProvider } from './provider'

import type { Owner } from '../store'
import type { InboxDeps, InboxFetch } from '../types'

const testUri = process.env.TEST_MONGODB_URI
const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const owner: Owner = { teamId, userId, membership: 0 }
const initiator = 'i'.repeat(43)
const saved = {
  inbox: config.mexericaPersonalInbox,
  calendar: config.mexericaGoogleCalendar,
  url: config.agent.publicBackendUrl,
}

let asana: ReturnType<typeof fakeAsana>
let off = () => {}
let clock = Date.now()
const deps = (): InboxDeps => ({ fetch: asana.fetch, now: () => clock })

async function signIn(extra: { write?: boolean; accountId?: string } = { write: true }) {
  const started = await startSignIn(
    { teamId, userId, source: 'asana', initiator, ...extra },
    deps(),
  )
  const url = new URL(started.authorizeUrl)
  const state = url.searchParams.get('state')!
  const back = await finishCallback({ state, code: 'código' }, deps())

  if ('error' in back) throw new Error(back.error)
  const { accountId } = await completeSignIn({ teamId, userId, initiator, ...back }, deps())

  return { accountId, asked: url.searchParams.get('scope')!.split(' ') }
}

/** An account that allowed comments, with its one task open. */
async function task() {
  const { accountId } = await signIn()

  return { accountId, key: `${accountId}:1:11` }
}

let operations = 0
const operation = () => `operation-${String(++operations).padStart(12, '0')}`

const send = (
  input: { accountId: string; key: string; operationId?: string; text?: string },
  using = deps(),
) => sendReply(owner, { operationId: operation(), text: 'Feito, segue amanhã', ...input }, using)

const check = (operationId: string) => checkReply(owner, operationId, deps())
const posts = () => asana.posts().length

/** A fetch that holds one request until released. */
function held(method: 'GET' | 'POST', piece: string) {
  const gate = Promise.withResolvers<void>()
  const arrived = Promise.withResolvers<void>()
  const fetch: InboxFetch = async (url, init) => {
    if ((init.method ?? 'GET') === method && url.includes(piece)) {
      arrived.resolve()
      await gate.promise
    }

    return asana.fetch(url, init)
  }

  return { deps: { ...deps(), fetch }, arrived: arrived.promise, release: gate.resolve }
}

describe.skipIf(!testUri)('personal Inbox: commenting on Asana', () => {
  beforeAll(async () => {
    if (config.mongoUri !== testUri || !/^nuphos_test(?:_|$)/u.test(config.mongoDb))
      throw new Error('Use an isolated nuphos_test database')
    await connectDb()
    config.mexericaGoogleCalendar = {
      ...saved.calendar,
      encryptionKey: 'b'.repeat(64),
      encryptionKeyPrevious: undefined,
      encryptionKeyId: 'k1',
    }
    config.agent.publicBackendUrl = 'https://api.example.test'
    configure(APP)
    off = registerInboxProvider(asanaProvider)
    await ready()
    await repliesReady()
  })
  afterAll(async () => {
    off()
    config.mexericaGoogleCalendar = saved.calendar
    config.agent.publicBackendUrl = saved.url
    config.mexericaPersonalInbox = saved.inbox
    await closeDb()
  })
  beforeEach(async () => {
    for (const each of [inboxAccounts(), inboxPending(), inboxMarks()]) await each.deleteMany({})
    await inboxReplies().deleteMany({})
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Equipe Exemplo',
      avatarUrl: '',
      ownerID: new ObjectId(),
      contactEmails: [],
      members: [{ userId: new ObjectId(userId), role: 'MEMBER', joinedAt: new Date(0) }],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    forgetAll()
    clock = Date.now()
    asana = fakeAsana()
    asana.now = () => clock
    asana.tasks.set('1', [fakeTask('11', { projects: [{ name: 'Entregas' }] })])
  })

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
    clock += GRACE_MS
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
    clock += GRACE_MS
    expect((await check(operationId)).state).toBe('sent')
    expect(posts()).toBe(1)
    const look = asana.calls.at(-1)!.url.searchParams

    expect(look.get('resource_subtype')).toBe('comment_added')
    expect(Date.parse(look.get('created_after')!)).toBeLessThan(clock - GRACE_MS)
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
    clock += 60_000
    const operationId = operation()

    asana.posting = 'network'
    await send({ accountId, key, operationId })
    clock += GRACE_MS
    expect(await check(operationId)).toMatchObject({ state: 'failed', reason: 'not_found' })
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
