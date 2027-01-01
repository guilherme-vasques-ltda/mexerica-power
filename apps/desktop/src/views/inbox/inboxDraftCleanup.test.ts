// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'

import type { AgentConversation } from '../../api/agent-types.ts'

type Page = { conversations: AgentConversation[]; nextCursor: string | null; hasMore?: boolean }
type Detail = { teamId: string; sessionId: string; openAnswerRequestIds?: string[] }
const store = new Map<string, string>()
const network = { onLine: true }

Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: { addEventListener: () => {}, removeEventListener: () => {} },
})
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: network })
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  },
})

const empty: Page = { conversations: [], nextCursor: null }
const detail = (ids?: string[]): Detail => ({
  teamId: 'team',
  sessionId: 'chat',
  openAnswerRequestIds: ids,
})
let listing: () => Promise<Page>
let conversation: () => Promise<Detail>
let clock = Date.now()

mock.method(Date, 'now', () => clock)
const confirm = mock.fn((_sessionId: string, _teamId: string) => conversation())

mock.module('../../api.ts', {
  namedExports: {
    api: { agentListConversations: () => listing(), agentGetConversation: confirm },
  },
})

const { setStorageAccount } = await import('../../app/accountStorage.ts')
const { createQueryClient } = await import('../../lib/query/client.ts')
const { claimAnswerDrafts, ANSWER_DRAFTS_KEY, keepAnswer } =
  await import('../../mexerica/question-drafts/kept.ts')
const { inboxListingQuery } = await import('./inboxListing.ts')
const { answerFailed, holdAnswer, unsentPlace } = await import('./unsentAnswers.ts')

const states = [{ words: 'draft', other: true, picked: [] }]
const place = (teamId = 'team') =>
  unsentPlace(teamId, 'chat', { id: 'ask', question: 'Which date?', ordinary: true })!
const put = (teamId = 'team') => {
  const words = place(teamId)

  keepAnswer('words', words.scope, { place: words, states })
  keepAnswer('files', `["ana","${teamId}","chat","ask",1]@ana@fixture`, {
    place: { teamId, sessionId: 'chat', requestId: 'ask', revision: 1 },
    files: [{ name: 'plan.txt' }],
  })
}
const disk = () => store.get(ANSWER_DRAFTS_KEY)

async function read(team = 'team', waitForCleanup = true) {
  const client = createQueryClient()

  try {
    await client.fetchQuery({ ...inboxListingQuery(team), retry: false })
    if (waitForCleanup) await new Promise((resolve) => setImmediate(resolve))
  } finally {
    client.clear()
  }
}

beforeEach(() => {
  clock += 600_001
  store.clear()
  setStorageAccount('ana@fixture')
  claimAnswerDrafts('ana')
  holdAnswer(place())
  listing = async () => empty
  conversation = async () => detail([])
  network.onLine = true
  confirm.mock.resetCalls()
  put()
})

test('a missing conversation does not hold the Inbox and is checked only every ten minutes', async () => {
  const pending = Promise.withResolvers<Detail>()
  const started = Promise.withResolvers<void>()

  conversation = () => {
    started.resolve()

    return pending.promise
  }
  const waiting = read('team', false)

  try {
    await started.promise
    assert.equal(
      await Promise.race([
        waiting.then(() => 'listed'),
        new Promise((resolve) => setImmediate(() => resolve('blocked'))),
      ]),
      'listed',
    )
  } finally {
    pending.resolve(detail())
    await waiting
  }
  conversation = async () => detail(['ask'])
  await read()
  clock += 599_999
  await read()
  assert.equal(confirm.mock.callCount(), 1)
  clock += 1
  await read()
  assert.equal(confirm.mock.callCount(), 2)
  assert.match(disk() ?? '', /draft/)
})

test('a successful listing and the matching conversation clear text and files of an ended question', async () => {
  put('other-team')
  await read()
  assert.equal(confirm.mock.callCount(), 1)
  assert.deepEqual(confirm.mock.calls[0]?.arguments.slice(0, 2), ['chat', 'team'])
  assert.deepEqual(Object.keys(JSON.parse(disk()!).words), [place('other-team').scope])
  assert.deepEqual(Object.keys(JSON.parse(disk()!).files), [
    '["ana","other-team","chat","ask",1]@ana@fixture',
  ])
})

test('a failed listing, a listing still loading, or no connection never clears the draft', async () => {
  const before = disk()
  const pending = Promise.withResolvers<Page>()

  listing = () => pending.promise
  const waiting = read()

  assert.equal(disk(), before)
  pending.reject(new Error('offline'))
  await assert.rejects(waiting, /offline/)
  network.onLine = false
  listing = async () => empty
  await read()
  assert.equal(disk(), before)
  assert.equal(confirm.mock.callCount(), 0)
})

test('an incomplete listing, unconfirmed conversation or another team cannot clear a draft', async () => {
  const before = disk()

  await read('other-team')
  assert.equal(disk(), before)
  assert.equal(confirm.mock.callCount(), 0)
  listing = async () => ({ ...empty, nextCursor: 'repeated' })
  await read()
  listing = async () => ({ ...empty, hasMore: true })
  await read()
  assert.equal(disk(), before)
  assert.equal(confirm.mock.callCount(), 0)
  listing = async () => empty

  for (const check of [
    async () => {
      throw new Error('not found')
    },
    async () => detail(),
    async () => ({ ...detail([]), teamId: 'other-team' }),
    async () => ({ ...detail([]), sessionId: 'other-chat' }),
  ]) {
    clock += 600_001
    conversation = check
    await read()
    assert.equal(disk(), before)
  }
})

test('an in-flight reply and a refused reply whose question is still open remain saved', async () => {
  const before = disk()

  holdAnswer(place(), states)
  await read()
  assert.equal(disk(), before)
  answerFailed('ask', undefined)
  conversation = async () => detail(['ask'])
  await read()
  assert.equal(confirm.mock.callCount(), 1)
  assert.equal(disk(), before)
})

test('a listed request hidden by the queue is not mistaken for a closed request', async () => {
  const before = disk()

  listing = async () => ({
    ...empty,
    conversations: [{ ...detail(['ask']), inputRequests: [] } as AgentConversation],
  })
  await read()
  assert.equal(confirm.mock.callCount(), 0)
  assert.equal(disk(), before)
})

test('an answer edited while confirmation loads is not removed', async () => {
  const pending = Promise.withResolvers<Detail>()
  const started = Promise.withResolvers<void>()

  conversation = () => {
    started.resolve()

    return pending.promise
  }
  const waiting = read()

  await Promise.race([started.promise, waiting])
  const words = place()
  const edited = [{ ...states[0]!, words: 'edited' }]

  keepAnswer('words', words.scope, { place: words, states: edited })
  pending.resolve(detail([]))
  await waiting
  await new Promise((resolve) => setImmediate(resolve))
  assert.match(disk() ?? '', /edited/)
  assert.doesNotMatch(disk() ?? '', /plan\.txt/)
})

test('a cancelled listing cannot confirm that a draft is closed', async () => {
  const client = createQueryClient()
  const pending = Promise.withResolvers<Page>()
  const before = disk()

  listing = () => pending.promise
  const waiting = assert.rejects(client.fetchQuery(inboxListingQuery('team')))

  await client.cancelQueries()
  pending.resolve(empty)
  await waiting
  await new Promise((resolve) => setImmediate(resolve))
  client.clear()
  assert.equal(confirm.mock.callCount(), 0)
  assert.equal(disk(), before)
})

test('a result taken before an account change does not remove drafts on the new account', async () => {
  const pending = Promise.withResolvers<Detail>()
  const started = Promise.withResolvers<void>()
  const before = disk()

  conversation = () => {
    started.resolve()

    return pending.promise
  }
  const waiting = read()

  await Promise.race([started.promise, waiting])
  setStorageAccount('ana@other-backend')
  pending.resolve(detail([]))
  await waiting
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(disk(), before)
})
