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
  metadata: { source: 'app' },
}
let linked: string[] = []
const stateWrites: Record<string, unknown>[] = []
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
    distinct: () => Promise.resolve(linked),
    replaceOne: (_filter: unknown, doc: Record<string, unknown>) => {
      if (name === 'mexerica_gate_reads_state') stateWrites.push(doc)

      return Promise.resolve({ matchedCount: 1, modifiedCount: 1 })
    },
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
  linked = []
  stateWrites.length = 0
  stored.scheduledGate = readsGate
  stored.enabled = true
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

describe('an outside link on the conversation, not only its stored type', () => {
  test('a Task that a Bot channel or a bridge mirrors is refused, and nothing is saved', async () => {
    Object.assign(config.mexericaGateReads, { enabled: true })
    linked = ['bound-session']
    await expect(save(newGate)).rejects.toMatchObject({ code: 'gate_reads_destination_shared' })
    expect(writes).toHaveLength(0)
  })

  test('a Task that carries a source of its own is refused', async () => {
    Object.assign(config.mexericaGateReads, { enabled: true })
    conversation = { ...privateTask, metadata: { source: 'slack' } }
    await expect(save(newGate)).rejects.toMatchObject({ code: 'gate_reads_destination_shared' })
  })
})

describe('only the human holder changes a saved check by reads', () => {
  const bot = { userId: OWNER, teamId: TEAM, agentCaller: true as const }
  const session = { userId: OWNER, teamId: TEAM, sessionId: 'some-task' }
  const colleague = new ObjectId().toHexString()
  const change = (actor: unknown, scheduledGate: unknown) =>
    updateTrigger(triggerId.toHexString(), actor as never, { scheduledGate } as never)

  test.each([
    ['removing it', null],
    ['taking its consent back', { kind: 'reads', ownerConsent: false }],
    ['replacing it with another check', newGate],
    ['replacing it with a command check', { kind: 'exec', command: 'true', ownerConsent: true }],
  ])('a Bot token refused %s, on a running Trigger and on a draft', async (_name, body) => {
    Object.assign(config.mexericaGateReads, { enabled: true })
    stored.enabled = false
    Object.assign(stored, { lifecycle: 'draft' })
    await expect(change(bot, body)).rejects.toMatchObject({ code: 'gate_owner_consent_required' })
    await expect(change(session, body)).rejects.toMatchObject({
      code: 'gate_owner_consent_required',
    })
    stored.enabled = true
    Object.assign(stored, { lifecycle: 'armed' })
    await expect(change(bot, body)).rejects.toMatchObject({ status: 403 })
    expect(writes).toHaveLength(0)
  })

  test('another member is refused too, and the owner still can', async () => {
    await expect(change({ userId: colleague, teamId: TEAM }, null)).rejects.toBeInstanceOf(Error)
    expect(writes).toHaveLength(0)
    await change(OWNER, null)
    expect(writes[0]?.$unset).toMatchObject({ scheduledGate: true })
  })
})

describe('what the check remembers follows the gate that was saved', () => {
  test('a new consent starts from an empty row of its own, which an older run cannot write over', async () => {
    Object.assign(config.mexericaGateReads, { enabled: true })
    await save(newGate)
    const saved = writes[0]?.$set?.scheduledGate as typeof readsGate

    expect(stateWrites).toHaveLength(1)
    expect(stateWrites[0]).toMatchObject({
      _id: `trigger:${triggerId.toHexString()}`,
      consentAt: saved.ownerConsent.approvedAt.getTime(),
      steps: {},
      errorStreak: 0,
      userId: OWNER,
      teamId: TEAM,
    })
    expect(stateWrites[0]?.revoked).toBeUndefined()
  })

  test('taking the consent back or removing the check closes the row to every run', async () => {
    await save({ kind: 'reads', ownerConsent: false })
    await save(null)
    expect(stateWrites).toHaveLength(2)
    for (const doc of stateWrites)
      expect(doc).toMatchObject({ revoked: true, consentAt: Number.MAX_SAFE_INTEGER, steps: {} })
  })

  test('a save that does not touch the check leaves what it remembers alone', async () => {
    await updateTrigger(triggerId.toHexString(), OWNER, { name: 'Renamed' } as never)
    expect(stateWrites).toHaveLength(0)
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
