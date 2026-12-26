// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { DAY, NOW, ago, col, count, ids, reset, seedTeam } from './fixtures'
import { ORIGIN_DOMAINS, dryRunOriginErasure, eraseOriginData } from './run'
import { jobs, savedManifest } from './store'

describe.skipIf(!process.env.TEST_MONGODB_URI)('team chat retention and local connections', () => {
  beforeAll(async () => {
    await connectDb()
    await reset()
  })
  afterAll(async () => {
    await closeDb()
  })

  test('the cutoff, interruptions, adjacent teams and receipts are independent', async () => {
    const owner = ids()
    const due = await seedTeam(owner.oid, ago(30))
    const young = await seedTeam(owner.oid, ago(29))
    const live = await seedTeam(owner.oid)
    const sessionId = due.toHexString()

    for (const id of [due, young, live]) {
      await col('agent_conversations').insertOne({
        sessionId: id.toHexString(),
        teamId: id.toHexString().toUpperCase(),
      })
      await col('agent_messages').insertOne({ sessionId: id.toHexString(), content: 'sample' })
      await col('agent_events').insertOne({ conversationId: id.toHexString() })
      await col('team_byos_bindings').insertOne({
        _id: id,
        awsRoles: [{ id: 'test' }],
        grafanaInstances: [],
      })
    }
    await col('agent_messages').insertOne({ sessionId, teamId: live.toHexString() })
    await col('agent_journal_seal').insertOne({ _id: `s:${sessionId}` as never })
    const report = (await dryRunOriginErasure(NOW)).find((r) => r.job.includes(sessionId))!

    expect(report.counts['team-chats']).toMatchObject({
      agent_conversations: 1,
      agent_messages: 1,
      agent_events: 1,
    })
    expect(report.counts['team-bindings']).toMatchObject({ team_byos_bindings: 1 })
    expect(await count('agent_messages', { sessionId })).toBe(2)
    const stopped = ORIGIN_DOMAINS.map((domain) =>
      domain.name === 'team-chats'
        ? {
            ...domain,
            erase: async (...args: Parameters<typeof domain.erase>) => {
              await domain.erase(...args)
              throw new Error('test interruption')
            },
          }
        : domain,
    )

    expect((await eraseOriginData(NOW, stopped)).held).toBe(1)
    expect(await count('agent_messages', { sessionId })).toBe(2)
    const next = new Date(NOW.getTime() + DAY / 2)

    await eraseOriginData(next)
    expect(await count('agent_messages', { sessionId })).toBe(1)
    expect(await count('agent_messages', { sessionId, teamId: live.toHexString() })).toBe(1)
    expect(await count('agent_events', { conversationId: sessionId })).toBe(0)
    expect(await count('agent_conversations', { sessionId })).toBe(0)
    expect(await count('team_byos_bindings', { _id: due })).toBe(0)
    for (const id of [young, live]) {
      expect(await count('agent_messages', { sessionId: id.toHexString() })).toBe(1)
      expect(await count('team_byos_bindings', { _id: id })).toBe(1)
    }
    const job = await jobs().findOne({ _id: report.job })

    expect(job?.hold?.reason).toBe('pending_domains')
    expect(job?.receipt).toBeUndefined()
    expect((await savedManifest(report.job, 'team-bindings'))?.counts.team_byos_bindings).toBe(1)
    expect((await savedManifest(report.job, 'team-chats'))?.counts.agent_messages).toBe(1)
    const after = (await dryRunOriginErasure(next)).find((r) => r.job === report.job)!

    expect(after.pending.agent_journal_seal).toBe(1)
    expect(after.counts['team-chats']?.agent_messages).toBe(0)
  })

  test('a mixed binding keeps provider grants pending while clearing local keys', async () => {
    const team = await seedTeam(ids().oid, ago(31))
    const grants = [{ id: 'pending-provider' }]

    await col('team_byos_bindings').insertOne({
      _id: team,
      awsRoles: [{ id: 'local' }],
      asanaAccounts: grants,
    })
    await eraseOriginData(NOW)
    const row = await col('team_byos_bindings').findOne({ _id: team })

    expect(row?.awsRoles).toBeUndefined()
    expect(row?.asanaAccounts).toEqual(grants)
    const report = (await dryRunOriginErasure(NOW)).find((item) =>
      item.job.includes(team.toHexString()),
    )!

    expect(report.pending.team_byos_bindings).toBe(1)
    expect((await jobs().findOne({ _id: report.job }))?.receipt).toBeUndefined()
  })
})
