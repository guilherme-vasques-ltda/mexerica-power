import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { teams as teamCollection } from '@/lib/identity/shared'

import { briefPreferences } from '../berga/brief-store'
import { ACTIVITY_COLLECTION } from '../plugins/platform/activity'
import { COLLECTION } from '../plugins/platform/store'
import { entries } from '../notebooks/store'
import { prepareDecision } from '../projects/decision-preview'
import { mongoProjectStore as store } from '../projects/store'

import {
  ACCOUNTS,
  getAccount,
  mailAccounts,
  newDirectAccount,
  removeAccount,
  saveAccount,
} from './accounts'
import { letter, owner, peer } from './follow-up-fixtures'
import { drainFollowUps, sweepFollowUps } from './follow-up-sweeper'
import { followUps } from './follow-ups'
import { activateMail, deactivateMail } from './plugin'

import type { DecisionProposal } from '../projects/decision'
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
  const member = new ObjectId(user.userId)
  const createdAt = new Date()

  await teamCollection().insertOne({
    _id: new ObjectId(user.teamId),
    ownerID: member,
    name: 'Test team',
    avatarUrl: '',
    members: [{ userId: member, role: 'ADMINISTRATOR', joinedAt: createdAt }],
    contactEmails: [],
    createdAt,
    updatedAt: createdAt,
  })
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
    'mexerica_projects',
    'mexerica_notebook_entries',
  ])
    await db()
      .collection(name)
      .deleteMany({ teamId: { $in: teams } })
  await teamCollection().deleteMany({ _id: { $in: teams.map((team) => new ObjectId(team)) } })
  await closeDb()
  for (const [name, value] of [
    [flag, previous[0]],
    [key, previous[1]],
  ] as const) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
})

const sweep = (minutes = 0, after?: string) =>
  sweepFollowUps(fake, () => new Date(Date.parse(at(now)) + minutes * 60_000), after)

test('two workers share one lease, a closed app gets one private card and a later reply clears it', async () => {
  await create()
  expect((await list())[0]?.state).toBe('scheduled')
  await Promise.all([sweep(), sweep()])
  const [a, b] = await Promise.all([list(), list()])

  expect(a).toEqual(b)
  expect(a).toHaveLength(1)
  expect(a[0]).toMatchObject({ state: 'pending' })
  expect(calls).toBe(2)
  expect(a[0]).not.toHaveProperty('peer')
  expect(a[0]).not.toHaveProperty('excerpt')
  expect(JSON.stringify(await getAccount(scope, accountId))).not.toContain('Proposta 42')
  expect(await list(await newPerson())).toEqual([])
  thread.push(letter(true, true, 'Segue o documento.'))
  await sweep(15)
  expect(await list()).toEqual([])
  expect(calls).toBe(3)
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
  await sweep()
  expect(await list()).toEqual([])
})

test('revocation in flight drops the result and prevents any further provider read', async () => {
  await create()
  during = async () => {
    revoked = true
  }
  await sweep()
  expect(await list()).toEqual([])
  await sweep(15)
  expect(calls).toBe(2)
  revoked = false
  await briefPreferences().updateOne(scope, { $inc: { 'consentRevision.email': 1 } })
  await sweep(15)
  expect(await list()).toEqual([])
  expect(calls).toBe(2)
  await deactivateMail(scope)
  await activateMail(scope)
  expect(await list()).toEqual([])
  await create()
  during = () => removeAccount(scope, accountId)
  await sweep()
  expect(await list()).toEqual([])
})

test('quiet hours and focus defer reads, outage offers a retry and never claims a missed deadline', async () => {
  await create()
  await briefPreferences().updateOne(scope, { $set: { timeZone: 'Asia/Tokyo' } })
  await sweep()
  expect((await list())[0]?.state).toBe('paused')
  await briefPreferences().updateOne(scope, { $set: { timeZone: 'UTC', focus: true } })
  await sweep(1)
  expect((await list())[0]?.state).toBe('paused')
  expect(calls).toBe(1)
  await briefPreferences().updateOne(scope, { $set: { focus: false } })
  offline = true
  await sweep(2)
  const card = (await list())[0]!

  expect(card.state).toBe('unavailable')
  expect(card).not.toHaveProperty('excerpt')
  await sweep(3)
  expect(calls).toBe(2)
  offline = false
  await run({ ...target(card.version), action: 'retry' })
  expect((await list())[0]?.state).toBe('pending')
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
  await sweep()
  const card = (await list())[0]!

  expect(card.state).toBe('pending')
  thread[1] = letter(false, true, 'Aprovo a 42')
  const detail = await run({ ...target(card.version), action: 'detail' })

  expect('current' in detail ? detail.current : undefined).toBe(false)
  expect(await list()).toEqual([])
})

test('restart recovers expired reservations and a later batch advances past ineligible accounts', async () => {
  await create()
  await mailAccounts().updateOne(
    { _id: accountId },
    {
      $set: {
        'followUps.0.lease': {
          id: 'taken-by-old-worker',
          until: new Date(Date.parse(at(now)) + 60_000),
        },
      },
    },
  )
  await sweep()
  expect(calls).toBe(1)
  const row = await getAccount(scope, accountId)

  if (row.provider !== 'gmail') throw new Error('Gmail expected')
  const otherTeam = new ObjectId().toHexString()

  teams.push(otherTeam)
  await mailAccounts().insertMany(
    Array.from({ length: 24 }, (_, index) => ({
      ...row,
      _id: `00000${index.toString(16).padStart(3, '0')}`,
      teamId: otherTeam,
      address: `person${index}@example.org`,
      followUps: row.followUps?.map(({ lease: _lease, ...item }) => item),
    })),
  )

  const cursor = await sweep(1)

  expect(cursor).toBe('00000017')
  expect(calls).toBe(1)
  await sweep(1, cursor)
  expect(calls).toBe(2)
  expect((await list())[0]?.state).toBe('pending')
  await mailAccounts().deleteMany({ teamId: otherTeam })
})

test('a new ambiguous answer suppresses a previously available approval draft', async () => {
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
  now = 17
  await sweep()
  const card = (await list())[0]!

  expect(card.state).toBe('pending')
  thread.push(letter(false, true, 'Aprovo a 41'))
  const detail = await followUps(
    scope,
    { ...target(card.version), action: 'detail' },
    fake,
    () => new Date(at(now)),
    async () => ({
      id: 'a',
      accountId,
      subject: 'Fictitious source',
      from: [],
      to: [],
      date: at(now),
      read: true,
      starred: false,
      answered: false,
      hasAttachments: false,
      cc: [],
      replyTo: [],
      text: '',
      html: null,
      blockedImages: 0,
      truncated: false,
      attachments: [],
    }),
  )

  expect(JSON.stringify(detail)).toContain('"state":"review"')
  expect((await list())[0]?.state).toBe('review')
})

function fakeSource() {
  return {
    id: 'a',
    accountId,
    subject: 'Fictitious source',
    from: [],
    to: [],
    date: at(now),
    read: true,
    starred: false,
    answered: false,
    hasAttachments: false,
    cc: [],
    replyTo: [],
    text: '',
    html: null,
    blockedImages: 0,
    truncated: false,
    attachments: [],
  }
}

for (const snoozed of [false, true]) {
  test(`opening ${snoozed ? 'a postponed' : 'an upcoming'} watch rechecks the reply without releasing an early reminder`, async () => {
    await create(19)
    if (snoozed) {
      now = 18
      const [item] = await list()

      await run({ ...target(item!.version), action: 'snooze', until: at(19) })
    }
    const [item] = await list()
    const detail = () =>
      followUps(
        scope,
        { ...target(item!.version), action: 'detail' },
        fake,
        () => new Date(at(now)),
        async () => fakeSource(),
      )

    expect(await detail()).toMatchObject({ current: true, state: 'scheduled' })
    expect(calls).toBe(2)
    expect((await list())[0]).toMatchObject({ state: 'scheduled', nextAt: item!.nextAt })
    thread.push(letter(true, true, 'Segue a versão final.'))
    expect(await detail()).toMatchObject({ current: false })
    expect(calls).toBe(3)
    expect(await list()).toEqual([])
  })
}

test('a competing opening cannot return a draft after a newer review', async () => {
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
  now = 17
  const [item] = await list()
  const requested = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  const action = { ...target(item!.version), action: 'detail' as const }
  const read = (message = async () => fakeSource()) =>
    followUps(scope, action, fake, () => new Date(at(now)), message)
  const first = read(async () => {
    requested.resolve()
    await resume.promise

    return fakeSource()
  })

  try {
    await requested.promise
    thread.push(letter(false, true, 'Aprovo a 41.'))
    expect(await read()).toMatchObject({ current: true, state: 'review' })
  } finally {
    resume.resolve()
  }
  const stale = await first

  expect(JSON.stringify(stale)).toBe(JSON.stringify({ ok: true, current: false, busy: true }))
})

test('confirming a different deadline records only the evidence seen in that detail', async () => {
  await create()
  thread.push(letter(false, true, 'Precisamos até amanhã.'))
  const [item] = await list()
  const detail = await followUps(
    scope,
    { ...target(item!.version), action: 'detail' },
    fake,
    () => new Date(at(now)),
    async () => fakeSource(),
  )

  expect(detail).toMatchObject({ current: true, state: 'review' })
  if (!('reviewedCheck' in detail) || typeof detail.reviewedCheck !== 'string')
    throw new Error('Missing review marker')
  await run({
    ...target(item!.version),
    action: 'save',
    sentConsent: true,
    dueAt: at(19),
    timeZone: 'UTC',
    mode: 'mine',
    peer,
    reviewedCheck: detail.reviewedCheck,
  })
  now = 18
  const [edited] = await list()

  expect(await run({ ...target(edited!.version), action: 'retry' })).toMatchObject({
    current: true,
  })
  expect((await list())[0]?.state).toBe('pending')
})

test('one drain handles more than two pages of due accounts with at most four provider calls in flight', async () => {
  await create()
  const row = await getAccount(scope, accountId)

  if (row.provider !== 'gmail') throw new Error('Gmail expected')
  await mailAccounts().insertMany(
    Array.from({ length: 48 }, (_, index) => ({
      ...row,
      _id: `00000${index.toString(16).padStart(3, '0')}`,
      address: `person${index}@example.org`,
    })),
  )
  let active = 0
  let peak = 0
  const check = await drainFollowUps(
    {
      ...fake,
      ask: async (account) => {
        active++
        peak = Math.max(peak, active)
        try {
          await Bun.sleep(15)
          const source = letter(false)

          source.payload!.headers!.find(({ name }) => name === 'To')!.value = account.address

          return { id: 'ab', messages: [source] }
        } finally {
          active--
        }
      },
    },
    () => new Date(at(now)),
  )

  expect(check).toMatchObject({ after: undefined, failures: 0, maxLagMs: 0 })
  expect(check.checks).toBeGreaterThanOrEqual(49)
  expect(peak).toBe(4)
  expect(
    await mailAccounts().countDocuments({ teamId: scope.teamId, 'followUps.state': 'pending' }),
  ).toBe(49)
})

test('a linked decision changes only the private deadline review, preserving an old client’s edit', async () => {
  const project = {
    _id: crypto.randomUUID(),
    teamId: scope.teamId,
    folder: 'campanha',
    name: 'Campanha',
    visibility: 'private' as const,
    memberIds: [],
    repos: [],
    instructions: '',
    createdBy: scope.userId,
    revision: 1,
    createdAt: new Date(at(now)),
    updatedAt: new Date(at(now)),
  }

  await store.insert(project)
  const saveProject = async (date: string) => {
    const proposal: DecisionProposal = {
      action: 'edit',
      subject: 'Campanha',
      reason: 'Data acordada internamente',
      conditions: [
        {
          action: 'set',
          condition: {
            key: 'deadline',
            kind: 'deadline',
            label: 'Prazo',
            value: { kind: 'date', date },
          },
        },
      ],
    }
    const ready = await prepareDecision(scope, project._id, proposal, () => true)

    if (ready.status !== 'preview') throw new Error('Expected decision preview')

    return await prepareDecision(scope, project._id, proposal, () => true, ready.receipt)
  }
  const initial = await saveProject('2028-02-02')
  const link = { projectId: project._id, decisionId: initial.id!, version: 1 }
  const schedule = {
    action: 'save' as const,
    accountId,
    messageId: 'a',
    peer,
    mode: 'reply' as const,
    dueAt: at(17),
    timeZone: 'UTC',
    sentConsent: true as const,
  }

  thread = [letter(true)]
  await run({ ...schedule, decisionLink: link })
  expect((await list())[0]).toMatchObject({ linkedDecision: link, dueAt: at(17) })
  expect((await list())[0]).not.toHaveProperty('decisionNeedsReview')

  await saveProject('2028-02-03')
  const changed = (await list())[0]!

  expect(changed).toMatchObject({
    decisionNeedsReview: true,
    state: 'scheduled',
    dueAt: at(17),
    nextAt: at(17),
  })
  await run({ ...schedule, version: changed.version, dueAt: at(18) })
  const edited = (await list())[0]!

  expect(edited).toMatchObject({
    decisionNeedsReview: true,
    dueAt: at(18),
    linkedDecision: { ...link, version: 2 },
  })
  const account = await getAccount(scope, accountId)

  expect(account.provider === 'gmail' && account.followUps?.[0]?.decisionLink).toEqual(link)
  await run({ ...target(edited.version), action: 'snooze', until: at(19) })
  expect((await list())[0]).toMatchObject({
    decisionNeedsReview: true,
    dueAt: at(18),
    nextAt: at(19),
  })
  now = 19
  await drainFollowUps(fake, () => new Date(at(now)))
  const checked = (await list())[0]!

  expect(checked).toMatchObject({ decisionNeedsReview: true, dueAt: at(18), state: 'pending' })
  const current = await followUps(
    scope,
    { ...target(checked.version), action: 'detail' },
    fake,
    () => new Date(at(now)),
    async () => ({ id: 'a' }) as never,
  )

  expect(current).toMatchObject({ current: true, decisionNeedsReview: true })
  expect(current).not.toHaveProperty('reviewedCheck')
  const stored = await entries().findOne({ _id: initial.id })

  expect(stored?.text).not.toContain(owner)
  expect(stored?.text).not.toContain(peer)
  await run({ ...schedule, version: checked.version, dueAt: at(20), decisionLink: null })
  expect((await list())[0]).not.toHaveProperty('linkedDecision')
  expect((await list())[0]).not.toHaveProperty('decisionNeedsReview')
})
