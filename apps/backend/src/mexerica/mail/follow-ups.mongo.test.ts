import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'

import { briefPreferences } from '../berga/brief-store'
import { ACTIVITY_COLLECTION } from '../plugins/platform/activity'
import { COLLECTION } from '../plugins/platform/store'

import { ACCOUNTS, getAccount, newDirectAccount, removeAccount, saveAccount } from './accounts'
import { letter, owner, peer } from './follow-up-fixtures'
import { followUps } from './follow-ups'
import { activateMail, deactivateMail } from './plugin'

import type { FollowUpAction } from './follow-up-policy'
import type { GmailConnection } from './gmail-connection'
import type { MailScope } from './plugin'

const flag = 'MEXERICA_MAIL_FOLLOW_UPS'
const key = 'LINEAR_TOKEN_ENCRYPTION_KEY'
const previous = [process.env[flag], process.env[key]]
const teams: string[] = []
const at = (hour: number) => new Date(Date.UTC(2028, 1, 2, hour)).toISOString()
let now = 16
let scope: MailScope
let accountId: string
let thread = [letter(false)]
let during: (() => Promise<unknown>) | undefined
let calls = 0
let revoked = false
let offline = false
const fake: Pick<GmailConnection, 'ask' | 'switchedOff'> = {
  switchedOff: async () => revoked,
  ask: async (row, _, what) => {
    calls++
    expect(row._id).toBe(accountId)
    expect(what.method).toBe('GET')
    if (what.path === '/messages/a') return thread[0]!
    expect(what.path).toBe('/threads/ab')
    await during?.()
    if (offline) throw new Error('offline')

    return { id: 'ab', messages: thread }
  },
}
const run = (action: FollowUpAction, person = scope) =>
  followUps(person, action, fake, () => new Date(at(now)))

async function list(person = scope) {
  const result = await run({ action: 'list' }, person)

  if (!('items' in result)) throw new Error('No list')

  return result.items
}
const create = (due = 17, version?: string) =>
  run({
    action: 'save',
    accountId,
    messageId: 'a',
    sentConsent: true,
    dueAt: at(due),
    timeZone: 'UTC',
    mode: 'mine',
    peer,
    version,
  })
const target = (version: string) => ({ accountId, messageId: 'a', version })
const newPerson = async () => {
  const user = { teamId: new ObjectId().toHexString(), userId: new ObjectId().toHexString() }

  teams.push(user.teamId)
  await activateMail(user)
  await briefPreferences().insertOne({
    ...user,
    email: true,
    timeZone: 'UTC',
    updatedAt: new Date(),
  })

  return user
}

beforeAll(async () => {
  if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
    throw new Error('Use an isolated test database')
  process.env[flag] = 'true'
  process.env[key] = 'a'.repeat(64)
  await connectDb()
})
beforeEach(async () => {
  now = 16
  calls = 0
  revoked = false
  offline = false
  during = undefined
  thread = [letter(false)]
  scope = await newPerson()
  const account = await newDirectAccount(
    scope,
    'gmail',
    { address: owner, displayName: '' },
    { subject: owner, access: ['read'], tokens: {} },
  )

  accountId = (await saveAccount(account))._id
})
afterAll(async () => {
  for (const name of [
    COLLECTION,
    ACTIVITY_COLLECTION,
    ACCOUNTS,
    'mexerica_berga_brief_preferences',
  ])
    await db()
      .collection(name)
      .deleteMany({ teamId: { $in: teams } })
  await closeDb()
  for (const [name, value] of [
    [flag, previous[0]],
    [key, previous[1]],
  ] as const) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
})

test('one private card per message across concurrent reads and restarts, no retained mail', async () => {
  await create()
  const [a, b] = await Promise.all([list(), list()])

  expect(a).toEqual(b)
  expect(a).toHaveLength(1)
  expect(a[0]).toMatchObject({ state: 'pending', excerpt: 'Proposta 42', peer })
  expect(JSON.stringify(await getAccount(scope, accountId))).not.toContain('Proposta 42')
  expect(await list(await newPerson())).toEqual([])
  thread.push(letter(true, true, 'Segue o documento.'))
  expect(await list()).toEqual([])
  expect(await list()).toEqual([])
  expect(calls).toBe(4)
})

test('date correction, old edit, snooze, dismissal and cancellation in flight', async () => {
  await create()
  const original = (await list())[0]!

  await create(19, original.version)
  await expect(run({ action: 'dismiss', ...target(original.version) })).rejects.toThrow()
  const scheduled = (await list())[0]!

  expect(scheduled.state).toBe('scheduled')
  now = 18
  await run({ action: 'snooze', ...target(scheduled.version), until: at(19) })
  const snoozed = (await list())[0]!

  expect(snoozed.nextAt).toBe(at(19))
  now = 19
  during = () => run({ action: 'dismiss', ...target(snoozed.version) })
  expect(await list()).toEqual([])
})

test('revocation before delivery, expiry of old permission, switch-off and account deletion', async () => {
  await create()
  during = async () => {
    revoked = true
  }
  expect(await list()).toEqual([])
  expect(await list()).toEqual([])
  expect(calls).toBe(2)
  revoked = false
  await briefPreferences().updateOne(scope, { $inc: { 'consentRevision.email': 1 } })
  expect(await list()).toEqual([])
  expect(calls).toBe(2)
  await deactivateMail(scope)
  await activateMail(scope)
  expect(await list()).toEqual([])
  await create()
  during = () => removeAccount(scope, accountId)
  expect(await list()).toEqual([])
  expect(await list()).toEqual([])
})

test('quiet hours and focus defer reads, outage never claims a missed deadline', async () => {
  await create()
  await briefPreferences().updateOne(scope, { $set: { timeZone: 'Asia/Tokyo' } })
  expect(await list()).toEqual([])
  await briefPreferences().updateOne(scope, { $set: { timeZone: 'UTC', focus: true } })
  expect(await list()).toEqual([])
  expect(calls).toBe(1)
  await briefPreferences().updateOne(scope, { $set: { focus: false } })
  offline = true
  const card = (await list())[0]

  expect(card?.state).toBe('unavailable')
  expect(card).not.toHaveProperty('excerpt')
})

test('outbound approval at the deadline, no API send or approval', async () => {
  thread = [letter(true)]
  await run({
    action: 'save',
    messageId: 'a',
    accountId,
    peer,
    mode: 'approval',
    reference: '42',
    dueAt: at(17),
    timeZone: 'UTC',
    sentConsent: true,
  })
  expect((await list())[0]?.state).toBe('scheduled')
  expect(calls).toBe(1)
  now = 17
  thread.push(letter(false, true, 'Vou olhar'))
  expect((await list())[0]?.state).toBe('pending')
  thread[1] = letter(false, true, 'Aprovo a 42')
  expect(await list()).toEqual([])
})
