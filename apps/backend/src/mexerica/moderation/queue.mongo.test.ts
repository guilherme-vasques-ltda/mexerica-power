import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { getNuphosUserForCredential } from '@/lib/identity/auth'
import { users } from '@/lib/identity/shared'

import { decideReport, listReports, moderationReports, readReport, saveReport } from './queue'
import { assertAccountNotSuspended, suspendAccount } from './suspension'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const now = new Date()
const DAY = 86_400_000
const userId = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const person = new ObjectId().toHexString()
const rows: ObjectId[] = []

async function sample(at = now) {
  const id = await saveReport(
    {
      userId,
      teamId,
      reason: 'Synthetic reason',
      target: { kind: 'member', memberId: person, accountId: person },
    },
    at,
  )

  rows.push(new ObjectId(id))

  return id
}

describe.skipIf(!enabled)('private moderation retention', () => {
  beforeAll(async () => {
    await connectDb()
  })
  afterAll(async () => {
    await moderationReports().deleteMany({ _id: { $in: rows } })
    await users().deleteOne({ _id: new ObjectId(person) })
    await closeDb()
  })

  test('the queue stops serving evidence at day 30 and Mongo expires it without an operator', async () => {
    const id = await sample()
    const previous = new Date(now.getTime() + 29 * DAY)
    const deadline = new Date(now.getTime() + 30 * DAY)

    expect((await readReport(id, previous))?.evidence?.reason).toBe('Synthetic reason')
    expect(await readReport(id, deadline)).toBeNull()
    expect((await listReports(deadline)).reports.map((item) => item.id)).not.toContain(id)
    const indexes = await moderationReports().indexes()

    expect(indexes).toContainEqual(
      expect.objectContaining({ key: { expiresAt: 1 }, expireAfterSeconds: 0 }),
    )
  })

  test('a successful decision keeps only the record; a failed action keeps evidence to retry', async () => {
    const id = await sample()
    const decision = { action: 'archive', at: now, operator: 'operator-reference' } as const

    await expect(
      decideReport(id, decision, async () => {
        throw new Error('Could not apply action')
      }),
    ).rejects.toThrow('Could not apply action')
    expect((await readReport(id, now))?.evidence?.reason).toBe('Synthetic reason')
    expect(await decideReport(id, decision, async () => {})).toBe(true)
    expect(await readReport(id, now)).toBeNull()
    expect(await decideReport(id, decision, async () => {})).toBe(false)
    expect(await moderationReports().findOne({ _id: new ObjectId(id) })).toEqual({
      _id: new ObjectId(id),
      kind: 'member',
      decision,
      expiresAt: new Date(now.getTime() + 392 * DAY),
    })
  })

  test('a reversible suspension stops sign-in and refuses existing credentials without deleting the account', async () => {
    const _id = new ObjectId(person)
    const issued = new Date(now.getTime() - DAY)

    await users().insertOne({
      _id,
      email: `${person}@example.test`,
      name: 'Synthetic member',
      username: person,
      avatarURL: '',
      language: 'en',
      createdAt: issued,
      updatedAt: issued,
    })

    expect(await getNuphosUserForCredential(person, issued)).not.toBeNull()
    expect(await suspendAccount(person, now)).toBe(true)
    expect(await suspendAccount(person, now)).toBe(true)
    expect(await getNuphosUserForCredential(person, issued)).toBeNull()
    await expect(assertAccountNotSuspended(person)).rejects.toMatchObject({ status: 403 })
    expect((await users().findOne({ _id }))?.deletedAt).toBeUndefined()
    await users().updateOne({ _id }, { $unset: { moderationSuspendedAt: '' } })
    await expect(assertAccountNotSuspended(person)).resolves.toBeUndefined()
    expect(await getNuphosUserForCredential(person, issued)).toBeNull()
    expect(await getNuphosUserForCredential(person, new Date(now.getTime() + DAY))).not.toBeNull()
  })
})
