import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { teams as teamCollection } from '@/lib/identity/shared'

import { briefPreferences } from '../berga/brief-store'
import { ACTIVITY_COLLECTION } from '../plugins/platform/activity'
import { COLLECTION } from '../plugins/platform/store'
import { entries } from '../notebooks/store'
import { readDeadlineCheck, saveDeadlineCheck } from '../projects/agreements/service'
import { mongoDecisions } from '../projects/agreements/store'
import { prepareDecision } from '../projects/decision-preview'
import { deliverableVersions } from '../projects/deliverables/history'
import { createDeliverable } from '../projects/deliverables/service'
import { deliverables, mongoDeliverableStore } from '../projects/deliverables/store'
import { mongoProjectStore as store } from '../projects/store'

import {
  ACCOUNTS,
  getAccount,
  mailAccounts,
  newDirectAccount,
  removeAccount,
  saveAccount,
} from './accounts'
import { contentOf, listDrafts, DRAFTS } from './drafts'
import { guardStockReply } from './stock-reply'
import { letter, owner, peer } from './follow-up-fixtures'
import { followUpBody } from './follow-up-policy'
import { readStockProof } from './follow-up-stock'
import { drainFollowUps, sweepFollowUps } from './follow-up-sweeper'
import { followUps } from './follow-ups'
import { activateMail, deactivateMail, runMail } from './plugin'

import type { DecisionProposal } from '../projects/decision'
import type { FollowUpAction } from './follow-up-policy'
import type { GmailConnection } from './gmail-connection'
import type { MailScope } from './plugin'

const flag = 'MEXERICA_MAIL_FOLLOW_UPS'
const stockFlag = 'MEXERICA_MAIL_FOLLOW_UP_STOCK'
const key = 'LINEAR_TOKEN_ENCRYPTION_KEY'
const previous = [process.env[flag], process.env[key], process.env[stockFlag]]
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
const run = (action: FollowUpAction, person = scope, clock = () => new Date(at(now))) =>
  followUps(person, action, fake, clock)

async function list(person = scope, clock?: () => Date) {
  const result = await run({ action: 'list' }, person, clock)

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
  process.env[stockFlag] = 'true'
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
    DRAFTS,
    'mexerica_berga_brief_preferences',
    'mexerica_projects',
    'mexerica_notebook_entries',
  ])
    await db()
      .collection(name)
      .deleteMany({ teamId: { $in: teams } })
  await teamCollection().deleteMany({ _id: { $in: teams.map((team) => new ObjectId(team)) } })
  await deliverables().deleteMany({ teamId: { $in: teams } })
  await deliverableVersions().deleteMany({ teamId: { $in: teams } })
  await closeDb()
  for (const [name, value] of [
    [flag, previous[0]],
    [key, previous[1]],
    [stockFlag, previous[2]],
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

const friday = (hour: number, minute = 0) => new Date(Date.UTC(2028, 0, 28, hour, minute))
const promised = friday(17).toISOString()
const monday = '2028-01-31T17:00:00.000Z'

async function linkedOwnReply() {
  let now = friday(15, 30)
  const clock = () => now
  const colleague = new ObjectId()
  const actor = { teamId: scope.teamId, userId: colleague.toHexString(), role: 'EDITOR' as const }
  const projectId = crypto.randomUUID()

  await teamCollection().updateOne(
    { _id: new ObjectId(scope.teamId) },
    { $push: { members: { userId: colleague, role: actor.role, joinedAt: clock() } } },
  )
  await store.insert({
    _id: projectId,
    teamId: scope.teamId,
    folder: 'campanha',
    name: 'Campanha',
    visibility: 'members',
    memberIds: [scope.userId],
    repos: [],
    instructions: '',
    createdBy: actor.userId,
    revision: 1,
    createdAt: clock(),
    updatedAt: clock(),
  })
  const publish = async (instant: string, decisionId?: string) => {
    const proposal: DecisionProposal = {
      action: 'edit',
      decisionId,
      subject: 'Entrega da campanha',
      reason: 'Prazo interno',
      conditions: [
        {
          action: 'set',
          condition: {
            key: 'deadline',
            kind: 'deadline',
            label: 'Prazo',
            value: { kind: 'instant', instant, timeZone: 'UTC' },
          },
        },
      ],
    }
    const preview = await prepareDecision(actor, projectId, proposal, () => true)

    if (preview.status !== 'preview') throw new Error('Expected a decision preview')
    const saved = await prepareDecision(actor, projectId, proposal, () => true, preview.receipt)

    if (saved.status !== 'saved') throw new Error('Expected a saved decision')

    return saved
  }
  const first = await publish(promised)
  const link = { projectId, decisionId: first.id, version: first.current.version }
  const read = (action: FollowUpAction) => followUps(scope, action, fake, clock)

  thread = [
    { ...letter(false, false, 'Responda até hoje às 17h.'), internalDate: String(+friday(15)) },
  ]
  await read(
    followUpBody.parse({
      action: 'save',
      accountId,
      messageId: 'a',
      peer,
      mode: 'mine',
      dueAt: promised,
      timeZone: 'UTC',
      sentConsent: true,
      decisionLink: link,
    }),
  )

  return {
    actor,
    link,
    clock,
    list: (person = scope) => list(person, clock),
    changeDelivery: () => publish(monday, first.id),
    detail: (version: string) =>
      followUps(
        scope,
        { ...target(version), action: 'detail' },
        fake,
        clock,
        async () => ({ id: 'a' }) as never,
      ),
    advance: (hour: number, minute = 0) => {
      now = friday(hour, minute)
    },
    reply: (hour: number, minute = 0) => {
      thread.push({
        ...letter(true, true, 'Segue o documento.'),
        internalDate: String(+friday(hour, minute)),
      })
    },
  }
}

test('a move from Friday to Monday invalidates two draft checks and leaves one private reminder for Friday at 17h', async () => {
  const watch = await linkedOwnReply()
  const { actor, link, clock } = watch
  const { projectId, decisionId } = link
  const deps = {
    projects: store,
    store: mongoDeliverableStore,
    decisions: mongoDecisions,
    now: clock,
  }
  const drafts = await Promise.all(
    ['Rascunho da página', 'Rascunho do e-mail'].map((title) =>
      createDeliverable(
        deps,
        actor,
        projectId,
        {
          kind: 'file',
          title,
          content: `Deadline: ${promised}`,
          folder: '',
          status: 'todo',
        },
        { botId: crypto.randomUUID(), sessionId: crypto.randomUUID() },
      ),
    ),
  )
  const [page, email] = drafts.map(({ id, revision }) => ({ id, revision }))

  await saveDeadlineCheck(deps, actor, projectId, decisionId, {
    expectedId: null,
    decisionVersion: link.version,
    deliverables: [page!, email!],
  })
  const comparison = await readDeadlineCheck(deps, actor, projectId, decisionId)

  expect(comparison).toMatchObject({ status: 'verified', expected: promised })
  const changed = await watch.changeDelivery()
  const outdated = await readDeadlineCheck(deps, actor, projectId, decisionId)

  expect(outdated).toMatchObject({ status: 'changed', version: changed.current.version })
  await saveDeadlineCheck(deps, actor, projectId, decisionId, {
    expectedId: outdated.checkId,
    decisionVersion: changed.current.version,
    deliverables: [page!, email!],
  })
  const compared = await readDeadlineCheck(deps, actor, projectId, decisionId)

  expect(compared).toMatchObject({
    status: 'divergent',
    expected: monday,
    items: [{ value: promised }, { value: promised }],
  })
  expect(JSON.stringify(compared)).not.toContain('Responda até hoje às 17h.')
  expect(JSON.stringify(compared)).not.toContain(owner)
  await activateMail(actor)
  await briefPreferences().insertOne({
    teamId: actor.teamId,
    userId: actor.userId,
    email: true,
    timeZone: 'UTC',
    updatedAt: clock(),
  })
  expect(await watch.list(actor)).toEqual([])
  const scheduled = await watch.list()

  expect(scheduled).toMatchObject([{ mode: 'mine', state: 'scheduled', dueAt: promised }])
  expect(scheduled[0]?.nextAt).toBe(friday(16).toISOString())
  expect(scheduled[0]).not.toHaveProperty('decisionNeedsReview')
  watch.advance(16)
  await Promise.all([drainFollowUps(fake, clock), drainFollowUps(fake, clock)])
  const [first, again] = await Promise.all([watch.list(), watch.list()])

  expect(first).toEqual(again)
  expect(first).toHaveLength(1)
  expect(first[0]).toMatchObject({
    mode: 'mine',
    state: 'pending',
    dueAt: promised,
    linkedDecision: { ...link, version: changed.current.version },
    decisionNeedsReview: true,
  })
  expect(first[0]).not.toHaveProperty('excerpt')
  expect(calls).toBe(2)
  watch.reply(16, 5)
  watch.advance(16, 15)
  await drainFollowUps(fake, clock)
  expect(await watch.list()).toEqual([])
  expect(await readDeadlineCheck(deps, actor, projectId, decisionId)).toMatchObject({
    status: 'divergent',
    expected: monday,
  })
})

test('a reply confirmed in Sent at 15h40 prevents even a linked deadline alert', async () => {
  const watch = await linkedOwnReply()

  await watch.changeDelivery()
  watch.reply(15, 40)
  watch.advance(15, 55)
  expect((await watch.list())[0]).not.toHaveProperty('decisionNeedsReview')
  watch.advance(16)
  await drainFollowUps(fake, watch.clock)
  expect(calls).toBe(2)
  expect(await watch.list()).toEqual([])
})

test('opening an own reply flags the moved deadline only once its mail check is due', async () => {
  const watch = await linkedOwnReply()

  await watch.changeDelivery()
  const early = (await watch.list())[0]!

  expect(await watch.detail(early.version)).not.toHaveProperty('decisionNeedsReview')
  watch.advance(16)
  const due = (await watch.list())[0]!

  expect(await watch.detail(due.version)).toMatchObject({
    state: 'pending',
    decisionNeedsReview: true,
  })
})

test('losing project access during the mail check hides the link and keeps the original promise', async () => {
  const watch = await linkedOwnReply()

  await watch.changeDelivery()
  during = () =>
    store.update(scope.teamId, watch.link.projectId, 1, { memberIds: [] }, watch.clock())
  watch.advance(16)
  await drainFollowUps(fake, watch.clock)
  const pending = (await watch.list())[0]!

  expect(pending).toMatchObject({ state: 'pending', dueAt: promised })
  expect(pending).not.toHaveProperty('decisionNeedsReview')
  expect(pending).not.toHaveProperty('linkedDecision')
  during = undefined
  const detail = await watch.detail(pending.version)

  expect(detail).toMatchObject({ current: true, state: 'pending' })
  expect(detail).not.toHaveProperty('linkedDecision')
  expect(detail).not.toHaveProperty('decisionNeedsReview')
})

const stockClock = (minute: number) => () => new Date(Date.parse(at(16)) + minute * 60_000)

async function createStockWatch() {
  await run({
    action: 'save',
    ...target(''),
    version: undefined,
    mode: 'mine',
    peer,
    dueAt: at(17),
    timeZone: 'UTC',
    sentConsent: true,
    stockCondition: { item: 'SHOE', variant: 'azul 38', minimum: 2, expiresAt: at(42) },
  })
  const watch = (await list())[0]!

  return { ...target(watch.version), sourceId: watch.stockCondition!.sourceId }
}

async function proof(minute: number) {
  const row = await getAccount(scope, accountId)

  if (row.provider !== 'gmail' || !row.followUps?.length) return

  return runMail(scope, (run) =>
    readStockProof(
      { scope, run, connection: fake, now: stockClock(minute) },
      row,
      row.followUps![0]!,
    ),
  )
}

test('a scoped stock record integrates with Gmail, survives ordinary schedule edits and never writes to Gmail', async () => {
  const record = await createStockWatch()
  const write = (revision: number, available: number, minute: number) =>
    run({ action: 'recordStock', ...record, revision, available }, scope, stockClock(minute))

  await write(0, 0, 1)
  expect(await proof(2)).toBeUndefined()
  await expect(
    run(
      {
        action: 'recordStock',
        ...record,
        sourceId: crypto.randomUUID(),
        revision: 1,
        available: 4,
      },
      scope,
      stockClock(2),
    ),
  ).rejects.toThrow()
  await write(1, 1, 2)
  expect(await proof(3)).toBeUndefined()
  const attempts = await Promise.allSettled([write(2, 2, 3), write(2, 2, 3)])

  expect(attempts.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
  const first = await proof(4)

  expect(first).toMatchObject({
    source: 'private-stock',
    sourceId: record.sourceId,
    item: 'SHOE',
    variant: 'azul 38',
    revision: 3,
  })
  await closeDb()
  await connectDb()
  expect(await proof(4)).toEqual(first)
  await expect(write(3, 7, 2)).rejects.toMatchObject({ code: 'mail_not_found' })
  expect(await proof(4)).toEqual(first)

  await create(18, record.version)
  const saved = (await list())[0]!

  expect(saved.version).not.toBe(record.version)
  expect(saved.stockCondition?.sourceId).toBe(record.sourceId)
  expect(await proof(5)).toEqual(first)
  expect(saved.stockCondition).not.toHaveProperty('record')
  await expect(run({ action: 'stockSource', ...record }, scope, stockClock(5))).rejects.toThrow()
  const source = { action: 'stockSource', ...record, version: saved.version } as const

  expect(await run(source, scope, stockClock(5))).toMatchObject({
    stockRecord: { available: 2, revision: 3 },
  })

  const other = await newPerson()

  await expect(run(source, { ...scope, userId: other.userId }, stockClock(5))).rejects.toThrow()
  await expect(run(source, { ...scope, teamId: other.teamId }, stockClock(5))).rejects.toThrow()
  await expect(run(source, other, stockClock(5))).rejects.toThrow()

  expect(await proof(24 * 60 + 4)).toBeUndefined()
  const beforeExpiry = calls

  await expect(run(source, scope, stockClock(26 * 60))).rejects.toThrow()
  expect(calls).toBe(beforeExpiry)

  during = async () => {
    revoked = true
  }
  expect(await proof(6)).toBeUndefined()
  during = undefined
  revoked = false
  thread = [letter(false), letter(true, true, '> I have sent the shoes')]
  expect(await proof(6)).toBeUndefined()
  for (const change of [
    'Não quero mais, pode cancelar meu pedido.',
    'Preciso da variante vermelha agora.',
  ]) {
    thread = [letter(false), letter(false, true, change)]
    expect(await proof(6)).toBeUndefined()
  }
  thread = [letter(false), letter(false, true, 'Pode desconsiderar.')]
  expect(await proof(6)).toBeUndefined()
  await run({ action: 'detail', ...target(saved.version) }, scope, stockClock(6))
  expect(await proof(7)).toBeUndefined()
  expect(await list()).toEqual([])
})

test('mailing lists and bulk notifications cannot start a stock watch even without a copy', async () => {
  for (const [name, value] of [
    ['List-ID', '<alerts.example.test>'],
    ['Precedence', 'LiSt'],
    ['Precedence', 'bulk'],
  ] as const) {
    const message = letter(false)

    message.payload?.headers?.push({ name, value })
    thread = [message]
    await expect(createStockWatch()).rejects.toThrow()
    expect(await list()).toEqual([])
  }
})

test('ending the stock condition discards its private source and leaves the original deadline', async () => {
  const record = await createStockWatch()

  await run({ action: 'recordStock', ...record, revision: 0, available: 0 }, scope, stockClock(1))
  await run({
    action: 'save',
    ...target(record.version),
    mode: 'mine',
    peer,
    dueAt: at(17),
    timeZone: 'UTC',
    sentConsent: true,
    stockCondition: null,
  })
  const saved = (await list())[0]!

  expect(saved.stockCondition).toBeUndefined()
  expect(saved.dueAt).toBe(at(17))
  await expect(run({ action: 'stockSource', ...record, version: saved.version })).rejects.toThrow()
})

test('20 labeled privacy, cancellation and concurrency cases keep the stock result private', async () => {
  const target = await createStockWatch()
  const read = { action: 'stockSource', ...target } as const
  const write = { action: 'recordStock', ...target } as const

  await run({ ...write, revision: 0, available: 0 }, scope, stockClock(1))
  await run({ ...write, revision: 1, available: 2 }, scope, stockClock(2))
  expect(await proof(3)).toBeDefined()
  const another = await newPerson()
  const otherAddress = 'another-owner@example.test'
  const otherAccount = await saveAccount(
    await newDirectAccount(
      scope,
      'gmail',
      { address: otherAddress, displayName: '' },
      { subject: otherAddress, access: ['read'], tokens: {} },
    ),
  )
  const readAt = (action: FollowUpAction = read, person = scope) =>
    run(action, person, stockClock(3))
  const testThread = async (...messages: typeof thread) => {
    thread = messages
    try {
      return await proof(3)
    } finally {
      thread = [letter(false)]
    }
  }
  const whenDisabled = async (name: string) => {
    process.env[name] = 'false'
    try {
      return await proof(3)
    } finally {
      process.env[name] = 'true'
    }
  }
  const whenGmailRevoked = async (inFlight: boolean) => {
    if (inFlight)
      during = async () => {
        revoked = true
      }
    else revoked = true
    try {
      return await proof(3)
    } finally {
      revoked = false
      during = undefined
    }
  }
  const whenEmailOff = async () => {
    await briefPreferences().updateOne(scope, { $set: { email: false } })
    try {
      return await proof(3)
    } finally {
      await briefPreferences().updateOne(scope, { $set: { email: true } })
    }
  }
  const withCopy = letter(false)

  withCopy.payload?.headers?.push({ name: 'Cc', value: 'someone@example.test' })
  const forwarded = letter(false)
  const subject = forwarded.payload?.headers?.find(({ name }) => name === 'Subject')

  if (subject) subject.value = 'Fwd: Fictitious request'
  const cases: [string, () => Promise<unknown>, string?][] = [
    ['other team', () => readAt(read, { ...scope, teamId: another.teamId }), 'mail_inactive'],
    ['other member', () => readAt(read, { ...scope, userId: another.userId }), 'mail_inactive'],
    ['other account', () => readAt({ ...read, accountId: otherAccount._id })],
    ['other message', () => readAt({ ...read, messageId: 'ffee' })],
    ['other stock source', () => readAt({ ...read, sourceId: crypto.randomUUID() })],
    ['old wait version', () => readAt({ ...read, version: crypto.randomUUID() })],
    ['stale stock write', () => readAt({ ...write, revision: 1, available: 0 })],
    ['stock capability disabled', () => whenDisabled(stockFlag)],
    ['Gmail follow-up capability disabled', () => whenDisabled(flag)],
    ['email notices turned off', whenEmailOff],
    ['Gmail disconnected', () => whenGmailRevoked(false)],
    ['Gmail access lost between reads', () => whenGmailRevoked(true)],
    ['original message deleted', () => testThread()],
    ['original message in spam', () => testThread({ ...letter(false), labelIds: ['SPAM'] })],
    [
      'different original sender',
      () => testThread(letter(false, false, '', 'someone@example.test')),
    ],
    ['third party copied on the original', () => testThread(withCopy)],
    ['forwarded original', () => testThread(forwarded)],
    [
      'direct cancellation',
      () => testThread(letter(false), letter(false, true, 'Pode desconsiderar.')),
    ],
    [
      'reply already fulfills request',
      () => testThread(letter(false), letter(true, true, 'Enviei os pedidos.')),
    ],
    ['authorization expired', () => proof(26 * 60)],
  ]
  const start = performance.now()
  const leaked = []

  for (const [reason, action, code = 'mail_not_found'] of cases) {
    const result = await action().catch((error: unknown) => {
      expect(error, reason).toMatchObject({ code })
    })

    if (result) leaked.push(reason)
  }
  process.stdout.write(
    JSON.stringify({
      stock_rehearsal: {
        blocked: cases.length,
        false_alarms: leaked.length,
        duration_ms: Math.round((performance.now() - start) * 100) / 100,
        model_calls: 0,
      },
    }) + '\n',
  )
  expect(cases).toHaveLength(20)
  expect(leaked).toEqual([])
  expect(await proof(4)).toBeDefined()
})

test('private restock notice needs opt-in, matches once, snoozes across clients and drops stale evidence', async () => {
  const name = 'MEXERICA_MAIL_FOLLOW_UP_STOCK'
  const old = process.env[name]

  process.env[name] = 'true'
  try {
    await run({
      action: 'save',
      accountId,
      messageId: 'a',
      sentConsent: true,
      dueAt: at(20),
      timeZone: 'UTC',
      mode: 'mine',
      peer,
      stockCondition: { item: 'Maré', variant: 'Blue 38', minimum: 2, expiresAt: at(21) },
    })
    const current = async () => (await list())[0]!
    const first = await current()
    const key = { ...target(first.version), sourceId: first.stockCondition!.sourceId }
    const stock = async (revision: number, available: number) => {
      await run(
        { action: 'recordStock', ...key, revision, available },
        scope,
        () => new Date(Date.parse(at(now)) + revision + 1),
      )
    }

    await stock(0, 0)
    await stock(1, 2)
    now = 17
    expect((await current()).stockNotice).toMatchObject({ enabled: false })
    await run({ action: 'stockNotice', ...key, choice: 'on' })
    const notice = (await current()).stockNotice

    if (!notice?.proof) throw new Error('Missing notice')
    expect(notice.proof).toMatchObject({ peer, revision: 2, available: 2 })
    const choice = {
      action: 'stockNotice' as const,
      ...key,
      token: notice.token,
      episode: notice.proof.episode,
      revision: 2,
    }

    await run({ ...choice, choice: 'later' })
    expect((await current()).stockNotice).not.toHaveProperty('proof')
    await expect(run({ ...choice, choice: 'dismiss' })).rejects.toThrow()
    now = 18
    const next = (await current()).stockNotice

    expect(next).toHaveProperty('proof.episode', choice.episode)
    await run({ ...choice, token: next?.token, choice: 'dismiss' })
    await stock(2, 3)
    now = 19
    expect((await current()).stockNotice).not.toHaveProperty('proof')
    await stock(3, 0)
    await stock(4, 2)
    now = 20
    expect((await current()).stockNotice).toHaveProperty('proof')
    thread.push(letter(true, true, 'Sent the requested item.'))
    expect((await current()).stockNotice).not.toHaveProperty('proof')
    revoked = true
    expect(await list()).toEqual([])
  } finally {
    if (old === undefined) delete process.env[name]
    else process.env[name] = old
  }
})

test('a restock draft binds the exact request, balance and recipient without sending', async () => {
  const name = 'MEXERICA_MAIL_FOLLOW_UP_STOCK'
  const old = process.env[name]

  process.env[name] = 'true'
  try {
    await run({
      action: 'save',
      accountId,
      messageId: 'a',
      sentConsent: true,
      dueAt: at(20),
      timeZone: 'UTC',
      mode: 'mine',
      peer,
      stockCondition: { item: 'Maré', variant: 'Blue 38', minimum: 1, expiresAt: at(21) },
    })
    const first = (await list())[0]!
    const key = { ...target(first.version), sourceId: first.stockCondition!.sourceId }

    await run({ action: 'stockNotice', ...key, choice: 'on' })
    for (const revision of [0, 1]) {
      await run(
        { ...key, action: 'recordStock', revision, available: revision },
        scope,
        () => new Date(Date.parse(at(now)) + revision + 1),
      )
    }
    now = 17
    const notice = (await list())[0]?.stockNotice

    if (!notice?.proof || !notice.token) throw new Error('No proof')
    const request = {
      action: 'stockReply' as const,
      ...key,
      token: notice.token,
      episode: notice.proof.episode,
      revision: 2,
      peer,
      from: owner,
      subject: 'Proposta 42',
      text: 'Available again.',
    }

    expect(notice.canSave).toBe(false)
    await expect(run(request)).rejects.toThrow()
    expect(await listDrafts(scope)).toHaveLength(0)
    await mailAccounts().updateOne(
      { _id: accountId },
      { $set: { 'direct.access': ['read', 'send'] } },
    )
    expect((await list())[0]?.stockNotice?.canSave).toBe(true)
    await expect(run({ ...request, peer: owner })).rejects.toThrow()
    await expect(run({ ...request, revision: 1 })).rejects.toThrow()
    await expect(run({ ...request, subject: 'Not reviewed' })).rejects.toThrow()
    const attempts = await Promise.allSettled([run(request), run(request)])

    expect(attempts.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect((await list())[0]?.stockNotice?.canPrepare).toBe(false)
    const drafts = await listDrafts(scope)

    expect(drafts).toHaveLength(1)
    const draft = drafts[0]!
    const content = contentOf(draft)

    expect(content).toMatchObject({
      to: [{ address: peer }],
      cc: [],
      bcc: [],
      files: [],
      reply: { id: 'a', threadId: 'ab' },
      text: request.text,
    })
    const guard = async (body = content) =>
      runMail(scope, async (mailRun) => {
        const row = await getAccount(scope, accountId)

        await guardStockReply(
          { scope, run: mailRun, connection: fake, now: () => new Date(at(now)) },
          row,
          draft,
          body,
        )
      })

    await guard()
    await expect(guard({ ...content, cc: content.to })).rejects.toThrow()
    await expect(guard({ ...content, to: [{ address: owner, name: '' }] })).rejects.toThrow()
    await run({ ...key, action: 'recordStock', revision: 2, available: 2 })
    await expect(guard()).rejects.toThrow()
    expect((await list())[0]?.stockNotice?.canPrepare).toBe(true)
    await expect(run(request)).rejects.toThrow()
    await run({ ...request, revision: 3, text: 'Reviewed again.' })
    expect((await list())[0]?.stockNotice?.canPrepare).toBe(false)
    expect(await listDrafts(scope)).toHaveLength(2)
    now = 18
    await run({ ...key, action: 'recordStock', revision: 3, available: 0 })
    await expect(guard()).rejects.toThrow()
    expect((await listDrafts(scope))[0]?.state).toBe('draft')
  } finally {
    if (old === undefined) delete process.env[name]
    else process.env[name] = old
  }
})

test('changing stock terms or reconnecting Gmail does not reuse the previous balance', async () => {
  const record = await createStockWatch()

  await run({ action: 'recordStock', ...record, revision: 0, available: 0 }, scope, stockClock(1))
  await run({ action: 'recordStock', ...record, revision: 1, available: 2 }, scope, stockClock(2))
  expect(await proof(3)).toMatchObject({ available: 2, variant: 'azul 38' })
  await run(
    {
      action: 'save',
      ...target(record.version),
      mode: 'mine',
      peer,
      dueAt: at(17),
      timeZone: 'UTC',
      sentConsent: true,
      stockCondition: { item: 'SHOE', variant: 'azul 39', minimum: 2, expiresAt: at(42) },
    },
    scope,
    stockClock(3),
  )
  const changed = (await list())[0]!
  const sourceId = changed.stockCondition!.sourceId
  const read = { action: 'stockSource', ...target(changed.version), sourceId } as const

  expect(sourceId).not.toBe(record.sourceId)
  expect(await run(read, scope, stockClock(4))).toMatchObject({ stockRecord: undefined })
  expect(await proof(4)).toBeUndefined()

  const reconnected = await saveAccount(
    await newDirectAccount(
      scope,
      'gmail',
      { address: owner, displayName: '' },
      { subject: owner, access: ['read'], tokens: {} },
    ),
  )

  expect(reconnected._id).toBe(accountId)
  expect(await list()).toEqual([])
  await expect(run(read, scope, stockClock(5))).rejects.toMatchObject({ code: 'mail_not_found' })
})

test('restock actions recheck the notice and consent shared by two windows', async () => {
  const key = await createStockWatch()
  const write = (revision: number, available: number, minute: number) =>
    run({ ...key, action: 'recordStock', revision, available }, scope, stockClock(minute))

  await run({ ...key, action: 'stockNotice', choice: 'on' }, scope, stockClock(1))
  await write(0, 0, 2)
  await write(1, 2, 3)
  const latest = async (minute: number) => (await list(scope, stockClock(minute)))[0]!.stockNotice!
  const first = await latest(4)
  const later = {
    ...key,
    action: 'stockNotice' as const,
    choice: 'later' as const,
    token: first.token,
    episode: first.proof!.episode,
    revision: first.proof!.revision,
  }

  for (const change of [
    { sourceId: crypto.randomUUID() },
    { token: crypto.randomUUID() },
    { episode: crypto.randomUUID() },
  ]) {
    await expect(run({ ...later, ...change }, scope, stockClock(4))).rejects.toMatchObject({
      code: 'mail_not_found',
    })
  }
  revoked = true
  await expect(run({ ...later, choice: 'off' }, scope, stockClock(4))).rejects.toMatchObject({
    code: 'mail_not_found',
  })
  revoked = false
  await write(2, 7, 5)
  await expect(run(later, scope, stockClock(6))).rejects.toMatchObject({ code: 'mail_not_found' })
  const current = await latest(6)
  const seen = { ...later, revision: current.proof!.revision }
  const reads = Promise.withResolvers<void>()
  let number = 0

  during = async () => {
    if (++number === 2) reads.resolve()
    await reads.promise
  }
  const attempts = await Promise.allSettled([
    run(seen, scope, stockClock(7)),
    run(seen, scope, stockClock(7)),
  ])

  during = undefined
  expect(attempts.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
  expect((await latest(8)).proof).toBeUndefined()

  await briefPreferences().updateOne(scope, { $inc: { 'consentRevision.email': 1 } })
  expect(await list()).toEqual([])
  await create(18, key.version)
  expect((await latest(9)).enabled).toBe(false)
})
