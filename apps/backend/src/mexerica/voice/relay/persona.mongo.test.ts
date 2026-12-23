// Who the voice is in a call, read from the server: the Bot's own name and role, who it talks with,
// and what is and is not connected, by name only. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb, db } from '@/lib/db'
import { teamMcpServers } from '@/lib/mcp/team-servers'
import { withBergaFullAccess } from '@/mexerica/berga/full-access-test-support'
import { BERGA_SOURCE } from '@/mexerica/berga/marker'
import { voiceConnections } from '@/routes/agent/voice-connections'
import { sendSpoken } from '@/routes/agent/voice-send'

import { setVoiceApp } from './app-side'
import { callPersona, personaLines } from './persona'

setVoiceApp({
  dispatch: () => Promise.reject(new Error('No route is called here')),
  send: sendSpoken,
  connected: voiceConnections,
})

const owner = new ObjectId()
const OWNER = owner.toHexString()
const TEAM = new ObjectId().toHexString()
const BOT = new ObjectId().toHexString()
const BERGA = new ObjectId().toHexString()
const given = new ObjectId()
const now = new Date()

describe.skipIf(!process.env.TEST_MONGODB_URI)('who the voice is in a call', () => {
  const lines = async (sessionId: string, userId = OWNER) =>
    (await personaLines(await callPersona({ userId, sessionId, teamId: TEAM }))).join('\n')

  beforeAll(async () => {
    await connectDb()
    const row = {
      userId: OWNER,
      teamId: TEAM,
      firstMessage: '',
      messageCount: 0,
      createdAt: now,
      lastActiveAt: now,
      credentialAccess: { mcpServerIds: [given.toHexString()] },
    }

    await db()
      .collection('users')
      .insertOne({
        _id: owner,
        name: 'Ana Souza',
        email: 'ana@example.test',
        createdAt: now,
      } as never)
    await agentConversations().insertMany([
      {
        ...row,
        sessionId: BOT,
        title: 'Pesquisadora',
        avatar: 'bot',
        instructions: 'Find papers.',
      },
      { ...row, sessionId: BERGA, title: 'BERGA', metadata: { source: BERGA_SOURCE } },
    ] as never)
    await teamMcpServers().insertMany(
      [
        { _id: given, name: 'papers' },
        { _id: new ObjectId(), name: 'billing' },
      ].map((server) => ({
        ...server,
        teamId: TEAM,
        url: `https://${server.name}.example.test/private`,
        headers: [],
        createdBy: OWNER,
        createdAt: now,
        updatedAt: now,
      })),
    )
  })
  afterAll(async () => {
    await db().collection('users').deleteOne({ _id: owner })
    await agentConversations().deleteMany({ teamId: TEAM })
    await teamMcpServers().deleteMany({ teamId: TEAM })
    await closeDb()
  })

  test('a Bot knows its name, its role, the person, and what is and is not connected', async () => {
    const said = await lines(BOT)

    expect(said).toContain('You are the Bot named "Pesquisadora"')
    expect(said).toContain('"Find papers."')
    expect(said).toContain('The person you talk with: "Ana Souza"')
    expect(said).toMatch(/Connected to this Bot now: "[^"]*papers[^"]*"/u)
    expect(said).toContain('not connected to this Bot: "billing"')
  })

  test('names only: no address, account or id goes to the voice', async () => {
    const said = await lines(BOT)

    for (const kept of ['https://', 'example.test', given.toHexString(), OWNER, TEAM])
      expect(said).not.toContain(kept)
  })

  test('Berga knows the person’s Bots, and its own connections while it may use them', async () => {
    const full = await withBergaFullAccess(true, () => lines(BERGA))

    expect(full).toContain('You are the Bot named "Berga"')
    expect(full).toContain('Bots you can hand work to: "Pesquisadora"')
    expect(full).toMatch(/Connected to this Bot now: "[^"]*papers[^"]*"/u)
    const coordinator = await withBergaFullAccess(false, () => lines(BERGA))

    expect(coordinator).toContain('Bots you can hand work to: "Pesquisadora"')
    expect(coordinator).not.toContain('papers')
  })

  test('another person’s call learns nothing of the Bot', async () => {
    expect(await lines(BOT, new ObjectId().toHexString())).toBe('')
  })
})
