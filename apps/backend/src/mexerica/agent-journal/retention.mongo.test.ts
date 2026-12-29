// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { getJournalCollection } from '@/lib/agent/journal-capture/helpers'
import { closeDb, connectDb } from '@/lib/db'
import { JournalWriter, verifyConversationChain } from '@/lib/journal'
import { buildComplianceSession } from '@/lib/journal/compliance-export'

import { KEPT, chainOf } from './chain'
import { stampJournalRetention } from './retention'

const DAY = 86_400_000
const sessionId = `journal-retention-${String(Date.now())}`
const days = config.journal.hotRetentionDays

async function append(at: Date) {
  const writer = new JournalWriter(await getJournalCollection(), () => at)

  return writer.append({
    eventId: `tool_call_intent|${sessionId}|${at.toISOString()}`,
    type: 'tool_call_intent',
    actor: { userId: 'person', teamId: 'team' },
    session: {
      conversationId: sessionId,
      requestId: null,
      streamId: null,
      toolCallId: null,
      modelId: null,
    },
    payload: { toolName: 'Bash' },
  })
}

const rows = async () =>
  (await getJournalCollection()).find({ sessionId }).sort({ seq: 1 }).toArray()

describe.skipIf(!process.env.TEST_MONGODB_URI)('retention of the audit journal', () => {
  beforeAll(async () => {
    await connectDb()
  })
  afterAll(async () => {
    config.journal.hotRetentionDays = days
    await (await getJournalCollection()).drop()
    await closeDb()
  })

  test('old rows get their own time plus the period, new ones are born with it', async () => {
    const base = new Date('2099-01-01T00:00:00Z')

    config.journal.hotRetentionDays = 0
    for (const day of [0, 1, 2]) await append(new Date(base.getTime() + day * DAY))
    expect((await rows()).some((row) => 'expiresAt' in row)).toBe(false)
    expect(await stampJournalRetention(0)).toBe(0)
    expect(await stampJournalRetention(30)).toBeGreaterThanOrEqual(3)
    config.journal.hotRetentionDays = 30
    await append(new Date(base.getTime() + 3 * DAY))
    expect((await rows()).map(({ expiresAt }) => expiresAt)).toEqual(
      [30, 31, 32, 33].map((day) => new Date(base.getTime() + day * DAY)),
    )
    const indexes = await (await getJournalCollection()).indexes()

    expect(indexes.find(({ key }) => 'expiresAt' in key)?.expireAfterSeconds).toBe(0)
  })

  test('a new period moves the deadlines already given; none keeps the rows and the mark', async () => {
    const base = new Date('2099-01-01T00:00:00Z')
    const deadlines = async () => (await rows()).map(({ expiresAt }) => expiresAt)
    const after = (period: number) =>
      [0, 1, 2, 3].map((day) => new Date(base.getTime() + (day + period) * DAY))

    await stampJournalRetention(90)
    expect(await deadlines()).toEqual(after(90))
    await stampJournalRetention(30)
    expect(await deadlines()).toEqual(after(30))
    expect(await stampJournalRetention(30)).toBe(0)

    await stampJournalRetention(0)
    expect(await deadlines()).toEqual([KEPT, KEPT, KEPT, KEPT])
    config.journal.hotRetentionDays = 0
    const { event } = await append(new Date('2099-01-04T12:00:00Z'))
    const kept = await rows()

    // The beginning had expired before the period was turned off, up to the row before this one.
    expect(kept.at(-1)).toMatchObject({ seq: event.seq, expiresAt: KEPT })
    expect(chainOf(kept.slice(-1)).startsAfter?.seq).toBe(event.seq - 1)

    await (await getJournalCollection()).deleteOne({ sessionId, seq: event.seq })
    config.journal.hotRetentionDays = 30
    await stampJournalRetention(30)
    expect(await deadlines()).toEqual(after(30))
  })

  test('a chain whose oldest rows expired still verifies, exports and grows', async () => {
    const journal = await getJournalCollection()

    await journal.deleteMany({ sessionId, seq: { $lte: 2 } })
    const { event } = await append(new Date('2099-01-05T00:00:00Z'))

    expect(event.seq).toBe(5)
    const docs = await rows()
    const exported = buildComplianceSession({
      sessionId,
      title: 'x',
      ownerUserId: null,
      docs,
      contentDivergenceCount: 0,
      sealedThrough: 0,
      lastAnchorAt: null,
    })

    expect(exported.integrity).toMatchObject({
      chainOk: true,
      eventCount: 3,
      verifiedThroughSeq: 5,
      startsAfter: { seq: 2, entryHash: docs[0]!.prevHash },
    })
    expect(JSON.stringify(exported)).not.toContain('expiresAt')
    // Without a deadline on the rows nothing expires, so a missing beginning is a deletion.
    const undated = docs.map(({ expiresAt: _expiresAt, ...row }) => row)

    expect(chainOf(undated).startsAfter).toBeUndefined()
    expect(verifyConversationChain(chainOf(undated).docs).ok).toBe(false)
    // Every row gone: the next one starts a new chain.
    await journal.deleteMany({ sessionId })
    expect((await append(new Date('2099-02-05T00:00:00Z'))).event.seq).toBe(1)
  })
})
