// What the Asana comment tests share: a team on MongoDB, a made-up Asana and a clock.
import { afterAll, beforeAll, beforeEach } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { completeSignIn, finishCallback, startSignIn } from '../flow'
import { registerInboxProvider } from '../providers'
import { checkReply, sendReply } from '../replies'
import { inboxReplies, repliesReady } from '../reply-store'
import { inboxAccounts, inboxMarks, inboxPending, ready } from '../store'

import { fakeAsana, fakeTask } from './fake-asana.fixture'
import { APP, configure } from './harness.fixture'
import { forgetAll } from './memory'
import { asanaProvider } from './provider'

import type { Owner } from '../store'
import type { InboxDeps, InboxFetch } from '../types'

export const teamId = new ObjectId().toHexString()
export const userId = new ObjectId().toHexString()
export const owner: Owner = { teamId, userId, membership: 0 }
export const initiator = 'i'.repeat(43)
const saved = {
  inbox: config.mexericaPersonalInbox,
  calendar: config.mexericaGoogleCalendar,
  url: config.agent.publicBackendUrl,
}

export const asana = fakeAsana()
let off = () => {}
let clock = Date.now()

export const deps = (): InboxDeps => ({ fetch: asana.fetch, now: () => clock })

export const pass = (ms: number) => {
  clock += ms
}

export const now = () => clock

export async function signIn(extra: { write?: boolean; accountId?: string } = { write: true }) {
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
export async function task() {
  const { accountId } = await signIn()

  return { accountId, key: `${accountId}:1:11` }
}

let operations = 0

export const operation = () => `operation-${String(++operations).padStart(12, '0')}`

export const send = (
  input: { accountId: string; key: string; operationId?: string; text?: string },
  using = deps(),
) => sendReply(owner, { operationId: operation(), text: 'Feito, segue amanhã', ...input }, using)

export const check = (operationId: string) => checkReply(owner, operationId, deps())
export const posts = () => asana.posts().length

/** A fetch that holds one request until released. */
export function held(method: 'GET' | 'POST', piece: string) {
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

export function useReplySuite(testUri: string | undefined) {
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
    asana.reset()
    asana.now = () => clock
    asana.tasks.set('1', [fakeTask('11', { projects: [{ name: 'Entregas' }] })])
  })
}
