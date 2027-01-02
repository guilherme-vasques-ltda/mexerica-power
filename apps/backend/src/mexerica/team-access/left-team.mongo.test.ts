// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { getSessionBypass, setSessionBypass } from '@/lib/agent/auto-mode/store'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { JOURNAL_COLLECTION, JournalWriter } from '@/lib/journal'
import { useIdentity } from '@/lib/test/doubles/identity'

import type { JournalDoc } from '@/lib/journal'

const person = new ObjectId()
const admin = new ObjectId()
const team = new ObjectId()
const userId = person.toHexString()
const teamId = team.toHexString()
const col = (name: string) => db().collection<Record<string, unknown>>(name)

useIdentity({ authenticateToken: (async () => ({ user: { id: userId } })) as never })
const { agent } = await import('@/routes/agent')
const { agentJournal } = await import('@/routes/agent-journal')
const app = new Hono().route('/agent', agent).route('/journal', agentJournal)

app.onError(errorHandler)

const headers = { authorization: 'Bearer test-token', 'content-type': 'application/json' }
const text = async (path: string) => (await app.request(path, { headers })).text()
const members = (role?: string) =>
  col('teams').updateOne(
    { _id: team },
    {
      $set: {
        members: [
          { userId: admin, role: 'ADMINISTRATOR', joinedAt: new Date() },
          {
            userId: person,
            role: role ?? 'EDITOR',
            joinedAt: new Date(),
            ...(role ? {} : { deletedAt: new Date() }),
          },
        ],
      },
    },
  )
const setMode = (bypass: boolean) =>
  app.request('/agent/auto-mode/bypass', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ sessionId: `team-${userId}`, bypass }),
  })

const HISTORY = [
  '/journal?view=events',
  '/journal?view=conversations',
  `/journal?view=events&teamId=${teamId}`,
  '/journal/export',
  `/journal/export?teamId=${teamId}`,
  '/agent/plans',
  '/agent/plans/7',
]

describe.skipIf(!process.env.TEST_MONGODB_URI)('someone who left the team', () => {
  beforeAll(async () => {
    await connectDb()
    const now = new Date()
    const writer = new JournalWriter(db().collection<JournalDoc>(JOURNAL_COLLECTION))

    await col('teams').insertOne({
      _id: team,
      name: 'team',
      avatarUrl: '',
      ownerID: admin,
      contactEmails: [],
      members: [],
      createdAt: now,
      updatedAt: now,
    })
    for (const [kind, of] of [
      ['team', { teamId }],
      ['own', {}],
    ] as const) {
      const sessionId = `${kind}-${userId}`

      await col('agent_conversations').insertOne({
        sessionId,
        userId,
        ...of,
        title: `${kind} title`,
        generalAccess: 'none',
        createdAt: now,
        lastActiveAt: now,
      })
      await writer.append({
        eventId: `tool_call_intent|${sessionId}`,
        type: 'tool_call_intent',
        actor: { userId, teamId: kind === 'team' ? teamId : null },
        session: {
          conversationId: sessionId,
          requestId: null,
          streamId: null,
          toolCallId: null,
          modelId: null,
        },
        payload: { toolName: 'Bash', inputRedacted: `${kind} content` },
      })
    }
    await col('plans').insertOne({
      createdBy: userId,
      teamId,
      number: 7,
      title: 'team title',
      steps: [],
      actions: [],
      status: 'proposed',
      createdAt: now,
      updatedAt: now,
    })
  })
  beforeEach(() => members('EDITOR'))
  afterAll(async () => {
    await col('teams').deleteOne({ _id: team })
    await col('agent_conversations').deleteMany({ userId })
    await col(JOURNAL_COLLECTION).deleteMany({ 'actor.userId': userId })
    await col('plans').deleteMany({ createdBy: userId })
    await closeDb()
  })

  test.each(HISTORY)('reads nothing of it at %s, until they return', async (path) => {
    expect(await text(path)).toMatch(/team (title|content)/)
    await members()
    expect(await text(path)).not.toMatch(/team (title|content)/)
    await members('VIEWER')
    expect(await text(path)).toMatch(/team (title|content)/)
  })

  test('still reads what belongs to no team', async () => {
    await members()
    expect(await text('/journal?view=events')).toContain('own content')
    expect(await text('/journal/export')).toContain('own content')
  })

  test('neither reads nor changes the permission mode of an Agent they made there', async () => {
    const sessionId = `team-${userId}`

    await setSessionBypass(sessionId, userId, false)
    await members()
    expect((await setMode(true)).status).toBe(404)
    expect(
      (await app.request(`/agent/auto-mode/bypass?sessionId=${sessionId}`, { headers })).status,
    ).toBe(404)
    expect(await getSessionBypass(sessionId, userId)).toBe(false)

    await members('VIEWER')
    expect((await setMode(true)).status).toBe(200)
    expect(await getSessionBypass(sessionId, userId)).toBe(true)
  })
})
