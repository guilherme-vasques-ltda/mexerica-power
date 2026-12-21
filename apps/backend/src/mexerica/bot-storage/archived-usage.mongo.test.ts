import '@/routes/agent'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { agent } from '@/routes/agent/router'

import { archivedBotUsage } from './archived-usage'
import { ensureBotStorageIndexes, storageFiles, storageSpaces } from './store'

import type { StorageFile, StorageSpace } from './types'
import type { AgentConversation } from '@/lib/agent/db'

const team = new ObjectId().toHexString()
const otherTeam = new ObjectId().toHexString()
const owner = new ObjectId().toHexString()
const at = new Date()
let fromAgent = false

useIdentity({
  authenticateToken: async () => ({
    user: { id: owner, name: 'Fixture owner' },
    ...(fromAgent ? { agentRun: true } : {}),
  }),
  getTeamMembership: async (_user, id) => (id === team ? { role: 'MEMBER' } : null),
})
const app = new Hono().route('/agent', agent)

app.onError((error, c) =>
  c.json({ error: error.message }, (error as { status?: 403 }).status ?? 500),
)
const row = (sessionId: string, changes?: Partial<AgentConversation>): AgentConversation => ({
  sessionId,
  teamId: team,
  userId: owner,
  avatar: '07-ada',
  title: sessionId,
  firstMessage: '',
  messageCount: 0,
  createdAt: at,
  lastActiveAt: at,
  archivedAt: at,
  ...changes,
})
const space = (ref: string, changes?: Partial<StorageSpace>): StorageSpace => ({
  ref,
  _id: `${team}-${ref}`,
  teamId: team,
  kind: 'bot',
  payerUserId: owner,
  location: { provider: 'local' },
  createdAt: at,
  updatedAt: at,
  ...changes,
})
const file = (
  ref: string,
  name: string,
  size: number,
  changes?: Partial<StorageFile>,
): StorageFile => ({
  _id: `${team}-${ref}-${name}`,
  spaceId: `${team}-${ref}`,
  teamId: team,
  name,
  folder: 'recebidos',
  size,
  contentType: 'text/plain',
  state: 'ready',
  origin: { kind: 'upload' },
  createdBy: { userId: owner },
  location: { provider: 'local' },
  objectKey: `fixture/${team}/${ref}/${name}`,
  createdAt: at,
  updatedAt: at,
  ...changes,
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('archived Bot storage with isolated MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await ensureBotStorageIndexes()
    await agentConversations().insertMany([
      row('mine'),
      row('empty'),
      row('active', { archivedAt: undefined }),
    ])
    await storageSpaces().insertMany([
      ...['mine', 'task', 'active', 'partial', 'empty', 'invalid', 'unknown', 'mixed'].map((ref) =>
        space(ref),
      ),
      space('paid-by-other', { payerUserId: 'other' }),
      space('other-owner'),
      space('wrong-team', { teamId: otherTeam }),
      space('group', { kind: 'group' }),
    ])
    await storageFiles().insertMany([
      file('mine', 'received', 1024),
      file('mine', 'trashed', 64, { trashedAt: at }),
      file('mine', 'pending', 90_000, { state: 'pending' }),
      file('mine', 'alien', 91_000, { teamId: otherTeam }),
      ...['task', 'active', 'paid-by-other', 'other-owner', 'wrong-team', 'group'].map((ref) =>
        file(ref, 'not-mine', 92_000),
      ),
      ...Array.from({ length: 101 }, (_, i) => file('partial', `${i}`, 7)),
      file('invalid', 'bad', -1),
      file('unknown', 'unavailable', 4_000, { state: 'unavailable' }),
      file('mixed', 'unavailable', 4_000, { state: 'unavailable' }),
      file('mixed', 'ready', 79),
    ])
  })

  afterAll(async () => {
    await storageSpaces().deleteMany({ teamId: { $in: [team, otherTeam] } })
    await storageFiles().deleteMany({ teamId: { $in: [team, otherTeam] } })
    await agentConversations().deleteMany({ teamId: team })
    await closeDb()
  })

  test('counts existing ready records only for own archived Bots in their private space', async () => {
    const rows = [
      row('mine'),
      row('empty'),
      row('partial'),
      row('missing'),
      row('invalid'),
      row('unknown'),
      row('mixed'),
      row('paid-by-other'),
      row('task', { avatar: undefined }),
      row('active', { archivedAt: undefined }),
      row('other-owner', { userId: 'other', participantIds: [owner] }),
      row('wrong-team', { teamId: otherTeam }),
      row('group', { kind: 'channel' }),
    ]
    const before = await storageSpaces().countDocuments({ teamId: team })

    expect(await archivedBotUsage(rows, team, owner)).toEqual({
      mine: { bytes: 1088, partial: false },
      empty: { bytes: 0, partial: false },
      partial: { bytes: 700, partial: true },
      mixed: { bytes: 79, partial: true },
    })
    expect(await storageSpaces().countDocuments({ teamId: team })).toBe(before)
  })

  test('only opted-in personal archived pages return measurements to a verified team member', async () => {
    const enabled = config.mexericaBotStorage.enabled
    const list = (query: string, teamId = team) =>
      app.request(`/agent/conversations?teamId=${teamId}&${query}`, {
        headers: { authorization: 'Bearer fixture' },
      })
    const read = async (query: string) => {
      const response = await list(query)

      expect(response.status).toBe(200)

      return (await response.json()) as {
        hasMore: boolean
        nextCursor: string | null
        archivedStorage?: Record<string, { bytes: number; partial: boolean }>
      }
    }
    const mine = 'scope=mine&sort=archived'
    const optedIn = `${mine}&archivedStorage=true`

    try {
      config.mexericaBotStorage.enabled = true
      expect(await read(mine)).not.toHaveProperty('archivedStorage')
      expect(await read('scope=team&sort=archived&archivedStorage=true')).not.toHaveProperty(
        'archivedStorage',
      )
      expect(await read(`${optedIn}&limit=31`)).not.toHaveProperty('archivedStorage')
      const firstPage = await read(`${optedIn}&limit=1`)

      expect(firstPage.hasMore).toBe(true)
      expect(firstPage.archivedStorage).toEqual({ empty: { bytes: 0, partial: false } })
      if (!firstPage.nextCursor) throw new Error('expected a cursor for the next archived page')
      const nextPage = await read(
        `${optedIn}&limit=1&cursor=${encodeURIComponent(firstPage.nextCursor)}`,
      )

      expect(nextPage.archivedStorage).toEqual({ mine: { bytes: 1088, partial: false } })
      expect(await read(optedIn)).toMatchObject({
        archivedStorage: { mine: { bytes: 1088, partial: false } },
      })
      expect((await list(optedIn, otherTeam)).status).toBe(403)
      fromAgent = true
      expect(await read(optedIn)).not.toHaveProperty('archivedStorage')
      config.mexericaBotStorage.enabled = false
      fromAgent = false
      expect(await read(optedIn)).not.toHaveProperty('archivedStorage')
    } finally {
      fromAgent = false
      config.mexericaBotStorage.enabled = enabled
    }
  })
})
