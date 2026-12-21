// A check by reads on a saved Trigger: it needs a conversation only the owner can read, taking the
// consent back keeps the check and blocks it, and what the person did is what the record shows.
import { afterEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { useDb } from '@/lib/test/doubles/db'

const OWNER = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const triggerId = new ObjectId()
const writes: Record<string, Record<string, unknown>>[] = []
const approvedAt = new Date('2026-12-21T09:00:00.000Z')
const readsGate = {
  kind: 'reads',
  steps: [{ op: 'notes_changed' }],
  ownerConsent: { approvedBy: OWNER, approvedAt },
}
const stored = {
  _id: triggerId,
  userId: OWNER,
  teamId: TEAM,
  name: 'Morning digest',
  messageTemplate: 'Summarize',
  triggerType: 'cron',
  cronExpression: '0 9 * * *',
  timeZone: 'UTC',
  targetSessionId: 'bound-session',
  enabled: true,
  configRevision: 1,
  scheduledGate: readsGate as unknown,
  createdAt: new Date(),
  updatedAt: new Date(),
}
const privateTask = {
  sessionId: 'bound-session',
  userId: OWNER,
  teamId: TEAM,
  generalAccess: 'none',
}
let conversation: Record<string, unknown> = privateTask

const rows: Record<string, unknown> = {
  teams: {
    _id: new ObjectId(TEAM),
    name: 'Team',
    ownerID: new ObjectId(OWNER),
    contactEmails: [],
    createdAt: new Date(),
    members: [{ userId: new ObjectId(OWNER), role: 'ADMINISTRATOR', joinedAt: new Date() }],
  },
}

function collection(name: string) {
  return {
    findOne: () =>
      Promise.resolve(
        name === 'agent_triggers'
          ? stored
          : name === 'agent_conversations'
            ? conversation
            : (rows[name] ?? null),
      ),
    countDocuments: () => Promise.resolve(0),
    findOneAndUpdate: () => Promise.resolve(null),
    updateOne: (_filter: unknown, update: Record<string, Record<string, unknown>>) => {
      if (name === 'agent_triggers') writes.push(update)

      return Promise.resolve({ matchedCount: 1, modifiedCount: 1 })
    },
    insertOne: () => Promise.resolve({ insertedId: null }),
    updateMany: () => Promise.resolve({ matchedCount: 0, modifiedCount: 0 }),
    deleteOne: () => Promise.resolve({ deletedCount: 0 }),
    deleteMany: () => Promise.resolve({ deletedCount: 0 }),
    find: () => ({ toArray: () => Promise.resolve([]) }),
  }
}

useDb({
  db: () => ({ collection }) as never,
  withTransaction: (body: (session: never) => Promise<void>) => body({} as never),
})

const { updateTrigger } = await import('./update')

afterEach(() => {
  writes.length = 0
  conversation = privateTask
  stored.scheduledGate = readsGate
  Object.assign(config.mexericaGateReads, { enabled: false })
})

const newGate = { kind: 'reads', steps: [{ op: 'notes_changed' }], ownerConsent: true }
const save = (scheduledGate: unknown) =>
  updateTrigger(triggerId.toHexString(), OWNER, { scheduledGate } as never)

describe('where a check by reads may wake the Bot', () => {
  test('a conversation only the owner can read is accepted', async () => {
    Object.assign(config.mexericaGateReads, { enabled: true })
    await save(newGate)
    expect(writes[0]?.$set).toMatchObject({ scheduledGate: { kind: 'reads' } })
  })

  test.each([
    ['one other people are invited to', { participantIds: ['someone'] }],
    ['one open to the whole team', { generalAccess: 'view' }],
    ['a chat', { kind: 'channel' }],
    ['an outside chat', { external: 'slack' }],
    ['one that is not the owner’s', { userId: new ObjectId().toHexString() }],
  ])('%s is refused, and nothing is saved', async (_name, extra) => {
    Object.assign(config.mexericaGateReads, { enabled: true })
    conversation = { ...privateTask, ...extra }
    await expect(save(newGate)).rejects.toMatchObject({ code: 'gate_reads_destination_shared' })
    expect(writes).toHaveLength(0)
  })
})

describe('taking the consent back', () => {
  test('keeps the check, marks it revoked and does not need the server switch', async () => {
    await save({ kind: 'reads', ownerConsent: false })
    const gate = writes[0]?.$set?.scheduledGate as typeof readsGate & {
      ownerConsent: { revokedAt?: Date }
    }

    expect(gate.steps).toEqual(readsGate.steps)
    expect(gate.ownerConsent.approvedBy).toBe(OWNER)
    expect(gate.ownerConsent.revokedAt).toBeInstanceOf(Date)
    expect(writes[0]?.$unset).not.toHaveProperty('scheduledGate')
  })

  test('works on a shared destination too: a revocation only closes the check', async () => {
    conversation = { ...privateTask, participantIds: ['someone'] }
    await save({ kind: 'reads', ownerConsent: false })
    expect(writes).toHaveLength(1)
  })

  test('removing the check is a separate, explicit save and clears it', async () => {
    await save(null)
    expect(writes[0]?.$unset).toMatchObject({ scheduledGate: true })
  })
})
