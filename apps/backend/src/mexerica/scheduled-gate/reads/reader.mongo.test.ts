// What a reads gate may read of a conversation, against a real MongoDB: the owner's own, readable
// under the product's own access policy. An outside chat (Slack) the owner started, an archived one,
// another person's and one of another team answer "not readable". Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db'
import { closeDb, connectDb, db } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { liveReadsPort } from './reader'

const userId = new ObjectId()
const teamId = new ObjectId()
const owner = { userId: userId.toHexString(), teamId: teamId.toHexString() }
const since = new Date('2026-12-21T10:00:00.000Z')
const until = new Date('2026-12-21T11:00:00.000Z')
const at = new Date('2026-12-21T10:30:00.000Z')
const run = new ObjectId().toHexString()
const ids = {
  own: `own-${run}`,
  slack: `slack-${run}`,
  archived: `archived-${run}`,
  other: `other-${run}`,
  elsewhere: `elsewhere-${run}`,
}

const conversation = (sessionId: string, extra: Record<string, unknown> = {}) => ({
  sessionId,
  userId: owner.userId,
  teamId: owner.teamId,
  kind: 'task' as const,
  generalAccess: 'none' as const,
  title: 'x',
  firstMessage: '',
  messageCount: 1,
  agentSessionIds: [],
  createdAt: at,
  lastActiveAt: at,
  ...extra,
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('reading a conversation for a reads gate', () => {
  beforeAll(async () => {
    await connectDb()
    await teams().insertOne({
      _id: teamId,
      name: 'Team',
      avatarUrl: '',
      ownerID: userId,
      contactEmails: [],
      members: [{ userId, role: 'MEMBER', joinedAt: new Date(Date.now() - 60_000) }],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    await agentConversations().insertMany([
      conversation(ids.own),
      conversation(ids.slack, { kind: 'channel', external: 'slack' }),
      conversation(ids.archived, { archivedAt: at }),
      conversation(ids.other, { userId: new ObjectId().toHexString() }),
      conversation(ids.elsewhere, { teamId: new ObjectId().toHexString() }),
    ] as never)
    await agentMessages().insertMany(
      Object.values(ids).map((sessionId) => ({
        sessionId,
        role: 'user',
        createdAt: at,
        metadata: {},
      })) as never,
    )
  })
  afterAll(async () => {
    await agentMessages().deleteMany({ sessionId: { $in: Object.values(ids) } })
    await agentConversations().deleteMany({ sessionId: { $in: Object.values(ids) } })
    await teams().deleteOne({ _id: teamId })
    await closeDb()
  })

  const count = (sessionId: string) =>
    liveReadsPort.conversationNewMessages(owner, sessionId, since, until)

  test('the owner’s own conversation answers with its new messages', async () => {
    expect(await count(ids.own)).toBe(1)
  })

  test('an outside chat the owner started, however it is stored, is refused', async () => {
    expect(await count(ids.slack)).toBeNull()
  })

  test('an archived one, another person’s, another team’s and a missing one are refused', async () => {
    expect(await count(ids.archived)).toBeNull()
    expect(await count(ids.other)).toBeNull()
    expect(await count(ids.elsewhere)).toBeNull()
    expect(await count(`missing-${run}`)).toBeNull()
  })

  test('hidden areas decline a scheduled read without reporting missing data', async () => {
    const hidden = db().collection('mexerica_area_preferences_v1')
    const flags = [
      config.mexericaPersonalNotes,
      config.mexericaPersonalPeople,
      config.mexericaPersonalTasks,
    ]
    const previous = flags.map((flag) => flag.enabled)
    const { jwtSecret } = config.auth
    const { peopleDates } = config.mexericaGateReads
    const read = () =>
      Promise.all([
        liveReadsPort.notesChanged(owner, since),
        liveReadsPort.taskStatus(owner, 'no-task'),
        liveReadsPort.peopleDate!(owner, { op: 'people_date', label: 'Birthday' }, 6, 3),
      ])

    try {
      config.auth.jwtSecret = crypto.randomUUID()
      config.mexericaGateReads.peopleDates = true
      for (const flag of flags) flag.enabled = true
      expect(await read()).toEqual([0, 'missing', false])
      await hidden.insertOne({ _id: userId, hidden: ['notes', 'tasks', 'people'] })
      expect(await read()).toEqual([null, null, null])
    } finally {
      flags.forEach((flag, i) => {
        flag.enabled = previous[i]!
      })
      config.auth.jwtSecret = jwtSecret
      config.mexericaGateReads.peopleDates = peopleDates
      await hidden.deleteOne({ _id: userId })
    }
  })
})
