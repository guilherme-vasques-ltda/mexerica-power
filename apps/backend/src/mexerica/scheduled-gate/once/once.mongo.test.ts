// One-time checks against a real MongoDB: the claim, the consent and the recovery are query
// semantics. No turn is ever started here. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentMessages } from '@/lib/agent/db'
import { agentConversations } from '@/lib/agent/db/shared'
import { deliverDueReminders } from '@/lib/agent/reminder-delivery'
import {
  cancelReminder,
  listReminders,
  reminders,
  setupReminderIndexes,
} from '@/lib/agent/reminders'
import { closeDb, connectDb } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'

import { RUN_LEASE_MS } from './policy'
import { checksSettled, takeScheduledCheck } from './run'
import { approveCheck, cancelCheck, createCheck, listChecks } from './service'
import { scheduledChecks, setupScheduledCheckIndexes } from './store'

import type { RunOverrides } from './run'
import type { ScheduledCheck } from './store'

const userId = new ObjectId().toHexString()
const teamId = new ObjectId()
const owner = { userId, teamId: teamId.toHexString() }
const sessionId = `once-${owner.teamId}`
const http = { kind: 'http', url: 'https://loja.example/pedidos?chave=abc123' }
const pushes: { title: string; body: string }[] = []
const notify = ((_users: string[], push: { title: string; body: string }) => {
  pushes.push(push)
}) as never
let requests = 0

const answering = (
  body = '{"pedidos": 42}',
  init: ResponseInit = { headers: { 'content-type': 'application/json' } },
): RunOverrides => ({
  lookup: async () => [{ address: '93.184.216.34', family: 4 }],
  request: async () => {
    requests += 1

    return new Response(body, init)
  },
})

const create = (check: unknown = http, agentCaller = false, leadMs = 60_000) =>
  createCheck({
    ...owner,
    sessionId,
    agentCaller,
    request: {
      label: 'Pedidos de hoje',
      dueAt: new Date(Date.now() + leadMs).toISOString(),
      check,
    },
  })

const reload = async (row: ScheduledCheck) => (await scheduledChecks().findOne({ _id: row._id }))!
const reminderOf = async (row: ScheduledCheck) =>
  (await reminders().findOne({ _id: new ObjectId((await reload(row)).reminderId) }))!

/** The sweep claimed the check's reminder and handed it over. */
async function fire(row: ScheduledCheck, overrides: RunOverrides = answering()) {
  expect(takeScheduledCheck(await reminderOf(row), notify, overrides)).toBe(true)
  await checksSettled()

  return reload(row)
}

const messages = () => agentMessages().find({ sessionId }).toArray()
const textOf = (message: { parts?: unknown }) =>
  ((message.parts as { text?: string }[] | undefined) ?? []).map((part) => part.text).join('')

describe.skipIf(!process.env.TEST_MONGODB_URI)('one-time checks', () => {
  beforeAll(async () => {
    await connectDb()
    await setupReminderIndexes()
    await setupScheduledCheckIndexes()
  })

  beforeEach(async () => {
    requests = 0
    pushes.length = 0
    await scheduledChecks().deleteMany({ userId })
    await reminders().deleteMany({ userId })
    await agentMessages().deleteMany({ sessionId })
    await agentConversations().deleteMany({ sessionId })
    await teams().deleteMany({ _id: teamId })
    await teams().insertOne({
      _id: teamId,
      name: 'once',
      avatarUrl: '',
      ownerID: new ObjectId(userId),
      contactEmails: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      members: [{ userId: new ObjectId(userId), role: 'ADMIN', joinedAt: new Date() }],
    } as never)
    await agentConversations().insertOne({
      sessionId,
      teamId: owner.teamId,
      userId,
      title: sessionId,
      firstMessage: 'hi',
      messageCount: 0,
      generalAccess: 'none',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
  })

  afterAll(async () => {
    await scheduledChecks().deleteMany({ userId })
    await reminders().deleteMany({ userId })
    await agentMessages().deleteMany({ sessionId })
    await agentConversations().deleteMany({ sessionId })
    await teams().deleteMany({ _id: teamId })
    await closeDb()
  })

  test('runs once at its time, writes one result and never repeats', async () => {
    const row = await create()
    const reminder = await reminderOf(row)

    expect(reminder.dueAt).toEqual(row.dueAt)
    const ended = await fire(row)

    expect(ended.status).toBe('done')
    expect(ended.result?.outcome).toBe('match')
    expect(ended.result?.excerpt).toBeUndefined()
    takeScheduledCheck(reminder, notify, answering())
    takeScheduledCheck(reminder, notify, answering())
    await checksSettled()
    expect(requests).toBe(1)
    const saved = await messages()

    expect(saved).toHaveLength(1)
    expect(textOf(saved[0]!)).toContain('loja.example')
    expect(textOf(saved[0]!)).not.toContain('abc123')
    expect(pushes).toHaveLength(1)
    expect((await reminderOf(row)).status).toBe('delivered')
  })

  test('two replicas that claim the same check read it once', async () => {
    const row = await create()
    const reminder = await reminderOf(row)

    for (let i = 0; i < 5; i++) takeScheduledCheck(reminder, notify, answering())
    await checksSettled()
    expect(requests).toBe(1)
  })

  test('the reminders sweep hands it over instead of writing a reminder', async () => {
    const row = await create({ kind: 'http', url: 'https://nao-existe.invalid/' })

    await deliverDueReminders(new Date(row.dueAt.getTime() + 1000), notify)
    await checksSettled()
    const saved = await messages()

    expect((await reload(row)).result?.outcome).toBe('error')
    expect(saved.map((message) => message.messageId)).toEqual([
      `scheduled-check-${row._id.toHexString()}`,
    ])
  })

  test('cancelled before its time, it never runs', async () => {
    const row = await create()
    const reminder = await reminderOf(row)

    await cancelCheck(owner, row._id.toHexString())
    expect((await reminderOf(row)).status).toBe('cancelled')
    takeScheduledCheck(reminder, notify, answering())
    await checksSettled()
    expect(requests).toBe(0)
    expect(await messages()).toHaveLength(0)
  })

  test('cancelled after the sweep claimed the reminder, it still never runs', async () => {
    const row = await create()

    await reminders().updateOne({ _id: (await reminderOf(row))._id }, { $set: { attempts: 1 } })
    await cancelCheck(owner, row._id.toHexString())
    expect((await fire(row)).status).toBe('cancelled')
    expect(requests).toBe(0)
    expect((await reminderOf(row)).status).toBe('cancelled')
  })

  test('the reminders’ own routes neither show nor cancel a check, nor hold its label', async () => {
    const row = await create()
    const reminder = await reminderOf(row)
    const scope = { userId }

    expect(await listReminders(scope, {})).toEqual([])
    await expect(cancelReminder(scope, reminder._id.toHexString())).rejects.toMatchObject({
      status: 404,
    })
    expect(reminder.text).not.toContain(row.label)
    expect((await fire(row)).status).toBe('done')
  })

  test('a reminder closed by a server that does not know checks leaves the check expired', async () => {
    const row = await create()

    await reminders().updateOne(
      { _id: (await reminderOf(row))._id },
      { $set: { status: 'delivered' } },
    )
    expect((await listChecks(owner)).map((check) => check.status)).toEqual(['expired'])
  })

  test('a check that already ran cannot be cancelled', async () => {
    const row = await create()

    await fire(row)
    await expect(cancelCheck(owner, row._id.toHexString())).rejects.toMatchObject({ status: 409 })
  })

  const revoked: [string, () => Promise<unknown>][] = [
    [
      'consent taken back',
      () => scheduledChecks().updateMany({ userId }, { $set: { 'consent.revokedAt': new Date() } }),
    ],
    [
      'consent of someone else',
      () => scheduledChecks().updateMany({ userId }, { $set: { 'consent.approvedBy': 'x' } }),
    ],
    [
      'role lowered to viewer',
      () => teams().updateOne({ _id: teamId }, { $set: { 'members.0.role': 'VIEWER' } } as never),
    ],
    ['removed from the team', () => teams().updateOne({ _id: teamId }, { $set: { members: [] } })],
    [
      'conversation archived',
      () => agentConversations().updateOne({ sessionId }, { $set: { archivedAt: new Date() } }),
    ],
  ]

  for (const [name, revoke] of revoked)
    test(`${name} before its time: nothing is read and the owner is told`, async () => {
      const row = await create()

      await revoke()
      expect((await fire(row)).status).toBe('refused')
      expect(requests).toBe(0)
      expect(pushes).toHaveLength(1)
    })

  test('switched off on the server, a stored check is refused', async () => {
    const row = await create()

    expect((await fire(row, { ...answering(), enabled: false })).status).toBe('refused')
    expect(requests).toBe(0)
  })

  test('a run cut short is reported as unknown and not repeated', async () => {
    const row = await create()

    await scheduledChecks().updateOne(
      { _id: row._id },
      { $set: { status: 'running', startedAt: new Date() } },
    )
    expect((await fire(row)).status).toBe('running')
    expect((await reminderOf(row)).nextAttemptAt.getTime()).toBeGreaterThan(Date.now())
    await scheduledChecks().updateOne(
      { _id: row._id },
      { $set: { startedAt: new Date(Date.now() - RUN_LEASE_MS - 1) } },
    )
    expect((await fire(row)).status).toBe('uncertain')
    expect(requests).toBe(0)
    expect(await messages()).toHaveLength(1)
  })

  test('a crash after the read only repeats the message', async () => {
    const row = await create()

    await scheduledChecks().updateOne(
      { _id: row._id },
      { $set: { status: 'done', result: { outcome: 'match', reason: 'http_match' } } },
    )
    await fire(row)
    expect(requests).toBe(0)
    expect(await messages()).toHaveLength(1)
  })

  test('more than a day late, it expires without reading', async () => {
    const row = await create()

    await scheduledChecks().updateOne(
      { _id: row._id },
      { $set: { dueAt: new Date(Date.now() - 25 * 3_600_000) } },
    )
    expect((await fire(row)).status).toBe('expired')
    expect(requests).toBe(0)
  })

  test('a private address found at run time is never reached', async () => {
    const row = await create()
    const ended = await fire(row, {
      ...answering(),
      lookup: async () => [{ address: '10.0.0.5', family: 4 }],
    })

    expect(ended.result?.outcome).toBe('error')
    expect(requests).toBe(0)
  })

  test('the answer is shown to its owner alone, and hidden where others read', async () => {
    await fire(await create())
    expect(textOf((await messages())[0]!)).toContain('"pedidos": 42')
    const shared = [
      { participantIds: [new ObjectId().toHexString()] },
      { participantIds: [], generalAccess: 'view' as const },
      { generalAccess: 'none' as const, parentSessionId: 'other' },
    ]

    for (const access of shared) {
      await agentMessages().deleteMany({ sessionId })
      await agentConversations().updateOne({ sessionId }, { $set: access })
      await fire(await create())
      expect(textOf((await messages())[0]!)).not.toContain('pedidos": 42')
    }
  })

  test('a Bot only proposes; nothing is scheduled until the owner accepts, once', async () => {
    const row = await create(http, true)
    const id = row._id.toHexString()

    expect(row.status).toBe('proposed')
    expect(await reminders().countDocuments({ userId })).toBe(0)
    const accepted = await Promise.allSettled([approveCheck(owner, id), approveCheck(owner, id)])

    expect(accepted.filter((one) => one.status === 'fulfilled')).toHaveLength(1)
    expect(await reminders().countDocuments({ userId, status: 'pending' })).toBe(1)
    expect((await fire(row)).status).toBe('done')
  })

  test('another person sees, accepts and cancels nothing', async () => {
    const id = (await create(http, true))._id.toHexString()
    const stranger = { ...owner, userId: new ObjectId().toHexString() }

    expect(await listChecks(stranger)).toEqual([])
    await expect(approveCheck(stranger, id)).rejects.toMatchObject({ status: 404 })
    await expect(cancelCheck(stranger, id)).rejects.toMatchObject({ status: 404 })
  })

  test('anything but a protected read is refused when it is created', async () => {
    const refused = [
      { ...http, method: 'POST' },
      { ...http, headers: { authorization: 'x' } },
      { ...http, url: 'http://loja.example/' },
      { ...http, url: 'https://127.0.0.1/' },
      { ...http, url: 'https://a:b@loja.example/' },
      { kind: 'exec', command: '/bin/date', ownerConsent: true },
      { kind: 'reads', steps: [{ op: 'notes_changed' }], ownerConsent: true },
      { kind: 'plugin' },
    ]

    for (const check of refused) await expect(create(check)).rejects.toBeInstanceOf(AppError)
    await expect(
      create({ kind: 'exec', command: '/bin/date', ownerConsent: true }, true),
    ).rejects.toMatchObject({ status: 403 })
    await expect(create(http, false, 1000)).rejects.toMatchObject({ status: 400 })
    expect(await scheduledChecks().countDocuments({ userId })).toBe(0)
  })
})
