import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { directorCandidates } from './director-gate'

const team = new ObjectId().toHexString()
const me = { teamId: team, userId: new ObjectId().toHexString() }
const mate = { teamId: team, userId: new ObjectId().toHexString() }
const now = new Date()
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000)

const task = (owner: typeof me, title: string, extra: Record<string, unknown> = {}) => ({
  ...owner,
  sessionId: randomUUID(),
  title,
  createdAt: ago(60),
  lastActiveAt: ago(30),
  messageCount: 2,
  metadata: { source: 'app' },
  generalAccess: 'none',
  taskReport: { id: randomUUID(), status: 'failed', summary: 'x', at: ago(20) },
  ...extra,
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('the Director reads the tower’s pages', () => {
  beforeAll(connectDb)
  afterAll(closeDb)
  afterEach(async () => {
    await agentConversations().deleteMany({ teamId: team })
  })

  test('only the person’s own tasks and the ones they take part in, quiet and in the window', async () => {
    await agentConversations().insertMany([
      task(me, 'Mine'),
      task(mate, 'Shared with me', { participantIds: [me.userId] }),
      task(mate, 'Team can read', { generalAccess: 'view' }),
      task(mate, 'Private to mate'),
      task(me, 'Still busy', { lastActiveAt: ago(1) }),
      task(me, 'Too old', { lastActiveAt: ago(8 * 24 * 60) }),
      task(me, 'Archived', { archivedAt: ago(5) }),
    ] as never[])
    const { fresh } = await directorCandidates(me, {
      now,
      focus: { kind: 'all' },
      seen: [],
      sweep: false,
    })

    expect(fresh.map((item) => item.title).sort((a, b) => a.localeCompare(b))).toEqual([
      'Mine',
      'Shared with me',
    ])
  })
  test('reads past a first page full of other people’s work', async () => {
    await agentConversations().insertMany([
      ...Array.from({ length: 90 }, (_, i) =>
        task(mate, `Team ${String(i)}`, { generalAccess: 'view', lastActiveAt: ago(10) }),
      ),
      task(me, 'Mine, further down'),
    ] as never[])
    const { fresh } = await directorCandidates(me, {
      now,
      focus: { kind: 'all' },
      seen: [],
      sweep: false,
    })

    expect(fresh.map((item) => item.title)).toEqual(['Mine, further down'])
  })
})
