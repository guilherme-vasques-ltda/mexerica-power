// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import {
  JOURNAL_COLLECTION,
  JournalWriter,
  ensureJournalIndexes,
  verifyConversationChain,
} from '@/lib/journal'
import { eventFromDoc } from '@/lib/journal/append'
import { chainOf } from '@/mexerica/agent-journal/chain'

import { DAY, ago, ids, reset, seedTeam, seedUser } from './fixtures'
import { journalDomain } from './journal'
import { eraseOriginData } from './run'
import { jobs } from './store'
import { teamChats } from './team-chats'

import type { JournalDoc } from '@/lib/journal'

const NOW = new Date('2001-06-01T12:00:00Z')
const none = () => []
const journal = () => db().collection<JournalDoc>(JOURNAL_COLLECTION)

/** One row per person given, in order, as a turn writes them. */
async function seedJournal(sessionId: string, teamId: string, people: string[]) {
  const writer = new JournalWriter(journal(), () => NOW)

  for (const userId of people)
    await writer.append({
      eventId: `tool_call_intent|${sessionId}|${ids().hex}`,
      type: 'tool_call_intent',
      actor: { userId, teamId },
      session: {
        conversationId: sessionId,
        requestId: null,
        streamId: null,
        toolCallId: null,
        modelId: null,
      },
      payload: { toolName: 'Bash', inputRedacted: `typed by ${userId}` },
    })
}

const rowsOf = (sessionId: string) => journal().find({ sessionId }).sort({ seq: 1 }).toArray()

function verified(rows: JournalDoc[]) {
  const { docs, erased, startsAfter } = chainOf(rows)

  return verifyConversationChain(docs.map(eventFromDoc), { resumeFrom: startsAfter, erased })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('audit journal on erasure', () => {
  beforeAll(async () => {
    await connectDb()
    await reset()
    await ensureJournalIndexes(journal())
  })
  afterAll(async () => {
    await journal().drop()
    await closeDb()
  })

  test("a deleted team's rows go, in any id case; another team's stay", async () => {
    const owner = ids()
    const team = await seedTeam(owner.oid, ago(31))
    const other = await seedTeam(owner.oid)
    const mine = `s-${ids().hex}`
    const theirs = `s-${ids().hex}`

    await seedJournal(mine, team.toHexString().toUpperCase(), [owner.hex, owner.hex])
    await seedJournal(theirs, other.toHexString(), [owner.hex])
    await eraseOriginData(NOW, [journalDomain('team')], none)
    const job = await jobs().findOne({ identity: team.toHexString() })

    expect(job?.state).toBe('done')
    expect(job?.receipt?.counts['team-journal']?.agent_journal).toBe(2)
    expect(await rowsOf(mine)).toEqual([])
    expect(await rowsOf(theirs)).toHaveLength(1)
  })

  test("a person's rows go with the account; a teammate's stay and still verify", async () => {
    const user = await seedUser(`${ids().hex}@x.test`)
    const person = user.toHexString()
    const mate = ids().hex
    const team = ids().hex
    const alone = `s-${ids().hex}`
    const shared = `s-${ids().hex}`

    await seedJournal(alone, team, [person, person])
    await seedJournal(shared, team, [person, mate, person, mate, person])
    const requestedAt = ago(31)

    await db()
      .collection('account_deletion_requests')
      .insertOne({
        _id: person as never,
        email: 'x',
        requestedAt,
        dueAt: new Date(requestedAt.getTime() + 30 * DAY),
        status: 'requested',
        updatedAt: requestedAt,
      })
    await eraseOriginData(NOW, [journalDomain('account')], none)

    expect(await rowsOf(alone)).toEqual([])
    const rows = await rowsOf(shared)

    expect(JSON.stringify(rows)).not.toContain(person)
    expect(chainOf(rows).docs.map(({ seq, actor }) => [seq, actor.userId])).toEqual([
      [2, mate],
      [4, mate],
    ])
    expect(verified(rows)).toMatchObject({ ok: true, eventCount: 2 })

    await seedJournal(shared, team, [mate])
    const grown = await rowsOf(shared)

    expect(grown.at(-1)?.seq).toBe(6)
    expect(verified(grown).ok).toBe(true)
    // Taking out a kept row, or a marker, still shows.
    expect(verified(grown.filter(({ seq }) => seq !== 2)).ok).toBe(false)
    expect(verified(grown.filter(({ seq }) => seq !== 3)).ok).toBe(false)
  })

  test('a server that seals keeps the rows, erases the rest and waits before the team goes', async () => {
    const owner = ids()
    const team = await seedTeam(owner.oid, ago(31))
    const teamId = team.toHexString()
    const sessionId = `s-${ids().hex}`
    const bucket = config.journal.s3Bucket

    await seedJournal(sessionId, teamId, [owner.hex, owner.hex])
    await db().collection('agent_conversations').insertOne({ sessionId, teamId })
    config.journal.s3Bucket = 'sealed'
    try {
      await eraseOriginData(NOW, [journalDomain('team'), teamChats], none)
      expect(await db().collection('agent_conversations').countDocuments({ sessionId })).toBe(0)
      expect(await rowsOf(sessionId)).toHaveLength(2)
      expect(await jobs().findOne({ identity: teamId })).toMatchObject({
        state: 'children',
        hold: { reason: 'residue', detail: 'team-journal.agent_journal' },
      })
      expect(await db().collection('teams').countDocuments({ _id: team })).toBe(1)
    } finally {
      config.journal.s3Bucket = bucket
    }
  })
})
