// What a member's own Trigger list returns, against a real database (#4167).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { BERGA_SOURCE } from '@/mexerica/berga/marker'

import { agentTriggers } from '../trigger-db'

import { triggerListFilter } from './list-filter'
import { listTriggers } from './read'

const TEAM = new ObjectId()
const MEMBER = new ObjectId()
const teamId = TEAM.toHexString()
const userId = MEMBER.toHexString()
const OLDEST = new ObjectId()
const destinations = Array.from({ length: 4 }, () => new ObjectId().toHexString())

describe.skipIf(!process.env.TEST_MONGODB_URI)('a member’s Trigger list', () => {
  beforeAll(async () => {
    await connectDb()
    const joinedAt = new Date('2026-11-01T00:00:00Z')

    await teams().insertOne({
      _id: TEAM,
      name: 'Trigger list',
      ownerID: MEMBER,
      createdAt: joinedAt,
      members: [{ userId: MEMBER, role: 'EDITOR', joinedAt }],
    } as never)
    // The oldest is enabled, and 100 disabled ones were created after it.
    await agentTriggers().insertMany(
      Array.from({ length: 101 }, (_, index) => ({
        ...(index === 0 ? { _id: OLDEST } : {}),
        teamId,
        userId,
        name: `Trigger ${String(index)}`,
        triggerType: 'webhook',
        enabled: index === 0,
        createdAt: new Date(joinedAt.getTime() + index * 60_000),
      })) as never,
    )
  })

  afterAll(async () => {
    await teams().deleteOne({ _id: TEAM })
    await agentTriggers().deleteMany({ teamId })
    await agentConversations().deleteMany({ sessionId: { $in: destinations } })
    await closeDb()
  })

  test('lists every Trigger the member owns, also past the newest 100', async () => {
    const listed = await listTriggers({ userId, teamId })

    expect(listed).toHaveLength(101)
    expect(listed.some((trigger) => trigger.id === OLDEST.toHexString())).toBe(true)
  })

  test('selects direct Triggers and only the owner’s reviewed weekly agenda for a Bot', async () => {
    const botId = new ObjectId().toHexString()
    const channelId = new ObjectId().toHexString()
    const agenda = {
      targetSessionId: channelId,
      routineAgendaBotId: botId,
      routineAgenda: 'accepted' as const,
    }
    const at = new Date()
    const base = {
      teamId,
      userId,
      triggerType: 'cron' as const,
      cronExpression: '0 9 * * 1',
      enabled: true,
      messageTemplate: 'Summarize the agenda',
      createdAt: at,
      updatedAt: at,
    }
    const { insertedIds } = await agentTriggers().insertMany([
      { ...base, targetSessionId: botId, name: 'Direct' },
      { ...base, ...agenda, name: 'Reviewed' },
      { ...base, ...agenda, name: 'Another member', userId: new ObjectId().toHexString() },
      { ...base, ...agenda, name: 'Another team', teamId: new ObjectId().toHexString() },
      { ...base, ...agenda, name: 'Pending', routineAgenda: 'review', enabled: false },
      { ...base, ...agenda, name: 'Declined', routineAgenda: 'declined', enabled: false },
    ])

    try {
      const rows = await agentTriggers()
        .find(triggerListFilter({ userId, teamId }, botId))
        .toArray()

      expect(rows).toHaveLength(2)
      expect(new Set(rows.map(({ name }) => name))).toEqual(new Set(['Direct', 'Reviewed']))
      expect(rows.find(({ routineAgenda }) => routineAgenda === 'accepted')?.targetSessionId).toBe(
        channelId,
      )
    } finally {
      await agentTriggers().deleteMany({ _id: { $in: Object.values(insertedIds) } })
    }
  })

  test('only marks a destination with the viewer’s Berga identity in the active team', async () => {
    const [theirs, lookalike, teammate, otherTeam] = destinations

    await agentConversations().insertMany([
      { sessionId: theirs, teamId, userId, metadata: { source: BERGA_SOURCE } },
      { sessionId: lookalike, teamId, userId, title: 'Berga' },
      {
        sessionId: teammate,
        teamId,
        userId: new ObjectId().toHexString(),
        metadata: { source: BERGA_SOURCE },
      },
      {
        sessionId: otherTeam,
        teamId: new ObjectId().toHexString(),
        userId,
        metadata: { source: BERGA_SOURCE },
      },
    ] as never)
    await agentTriggers().insertMany(
      destinations.map((targetSessionId) => ({
        teamId,
        userId,
        targetSessionId,
        name: targetSessionId,
        triggerType: 'cron',
        cronExpression: '30 7 * * *',
        enabled: true,
        createdAt: new Date(),
      })) as never,
    )

    const listed = (await listTriggers({ userId, teamId })).filter(({ targetSessionId }) =>
      destinations.includes(targetSessionId ?? ''),
    )

    expect(listed).toHaveLength(destinations.length)
    expect(
      listed.filter(({ targetBerga }) => targetBerga).map(({ targetSessionId }) => targetSessionId),
    ).toEqual([theirs])
  })
})
