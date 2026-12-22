// What may pause a Trigger from a reads check, against a real MongoDB: only a run of the consent the
// Trigger holds now. The write itself carries the consent, so a run of an older one, a check taken back
// or away, and another kind of check pause nothing. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentTriggers } from '@/lib/agent/trigger-db'
import { closeDb, connectDb } from '@/lib/db'

import { liveGatePauseDeps } from './auto-pause'

const userId = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const approvedAt = new Date('2026-12-21T10:00:00.000Z')
const now = new Date('2026-12-21T11:00:00.000Z')
const ids: ObjectId[] = []

const readsGate = (extra: Record<string, unknown> = {}) => ({
  kind: 'reads' as const,
  steps: [{ op: 'notes_changed' as const }],
  ownerConsent: { approvedBy: userId, approvedAt, ...extra },
})

async function trigger(scheduledGate: unknown) {
  const _id = new ObjectId()

  ids.push(_id)
  await agentTriggers().insertOne({
    _id,
    userId,
    teamId,
    name: 'Daily',
    messageTemplate: 'Go',
    triggerType: 'cron',
    cronExpression: '0 9 * * *',
    targetSessionId: 'task',
    enabled: true,
    configRevision: 1,
    scheduledGate,
    createdAt: now,
    updatedAt: now,
  } as never)

  return _id
}

const refOf = (_id: ObjectId, consentAt: number) => ({
  source: 'trigger' as const,
  sourceId: _id.toHexString(),
  userId,
  teamId,
  consentAt,
})
const enabled = async (_id: ObjectId) => (await agentTriggers().findOne({ _id }))?.enabled

describe.skipIf(!process.env.TEST_MONGODB_URI)('pausing a Trigger from its reads check', () => {
  beforeAll(connectDb)
  afterAll(async () => {
    await agentTriggers().deleteMany({ _id: { $in: ids } })
    await closeDb()
  })

  test('a run of the consent the Trigger holds now pauses it', async () => {
    const _id = await trigger(readsGate())
    const paused = await liveGatePauseDeps.pause(refOf(_id, approvedAt.getTime()), 'why', now)

    expect(paused).toMatchObject({ name: 'Daily' })
    expect(await enabled(_id)).toBe(false)
  })

  test('a run of an older consent pauses nothing, and the Trigger stays as it was', async () => {
    const _id = await trigger(readsGate())

    expect(
      await liveGatePauseDeps.pause(refOf(_id, approvedAt.getTime() - 1), 'why', now),
    ).toBeNull()
    expect(
      await liveGatePauseDeps.pause(refOf(_id, approvedAt.getTime() + 1), 'why', now),
    ).toBeNull()
    expect(await enabled(_id)).toBe(true)
  })

  test('a check taken back, or replaced by another kind, is not paused by its old runs', async () => {
    const revoked = await trigger(readsGate({ revokedAt: now }))
    const replaced = await trigger({ kind: 'exec', command: 'true' })
    const none = await trigger(undefined)

    for (const _id of [revoked, replaced, none])
      expect(await liveGatePauseDeps.pause(refOf(_id, approvedAt.getTime()), 'why', now)).toBeNull()
    for (const _id of [revoked, replaced, none]) expect(await enabled(_id)).toBe(true)
  })
})
