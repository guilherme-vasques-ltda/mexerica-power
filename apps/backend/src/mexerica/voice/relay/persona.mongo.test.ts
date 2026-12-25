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
const OTHER = new ObjectId().toHexString()
const MEMBER = new ObjectId().toHexString()
const MEMBER_BOT = new ObjectId().toHexString()
const given = new ObjectId()
const now = new Date()

describe.skipIf(!process.env.TEST_MONGODB_URI)('who the voice is in a call', () => {
  const lines = async (sessionId: string, userId = OWNER, teamId = TEAM) =>
    (
      await personaLines(
        await callPersona({ userId, sessionId, teamId, provider: 'openai', model: 'gpt-live-1.2' }),
      )
    ).join('\n')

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
    await db()
      .collection('teams')
      .insertOne({
        _id: new ObjectId(TEAM),
        ownerID: owner,
        createdAt: now,
        name: 'Fictitious team',
        members: [
          { userId: owner, role: 'ADMINISTRATOR' },
          { userId: new ObjectId(MEMBER), role: 'MEMBER' },
        ],
      } as never)
    await agentConversations().insertMany([
      { ...row, userId: MEMBER, sessionId: MEMBER_BOT, title: 'Do membro', avatar: 'bot' },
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
    await db()
      .collection('teams')
      .deleteOne({ _id: new ObjectId(TEAM) })
    await db()
      .collection('team_byos_bindings')
      .deleteOne({ _id: new ObjectId(TEAM) })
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

  test('a call to another Bot speaks as that one, with its own AI and connections', async () => {
    await agentConversations().insertOne({
      userId: OWNER,
      teamId: TEAM,
      sessionId: OTHER,
      title: 'Vendedora',
      avatar: 'bot',
      instructions: 'Sell.',
      agentRuntime: 'codex',
      initialSessionConfig: { model: 'gpt-6.1-terra' },
      credentialAccess: {},
      firstMessage: '',
      messageCount: 0,
      createdAt: now,
      lastActiveAt: now,
    } as never)
    const said = await lines(OTHER)

    expect(said).toContain('You are the Bot named "Vendedora"')
    expect(said).not.toContain('Pesquisadora')
    expect(said).toContain('"Codex, model gpt 6.1 terra"')
    expect(said).toContain('"OpenAI, gpt live 1.2"')
    expect(said).not.toContain('Connected to this Bot now')
    expect(said).toMatch(/not connected to this Bot: "[^"]*papers[^"]*"/u)
  })

  test('a service the team has and this Bot was not given is told as not connected', async () => {
    await db()
      .collection('team_byos_bindings')
      .insertOne({
        _id: new ObjectId(TEAM),
        linearWorkspaces: [
          {
            id: new ObjectId(),
            label: 'Fixture',
            workspaceId: 'fixture',
            workspaceName: 'Fixture',
          },
        ],
      } as never)
    expect(await lines(BOT)).toMatch(/not connected to this Bot: "[^"]*Linear[^"]*"/u)
  })

  test('a team the call was not opened in gives nothing', async () => {
    expect(await lines(BOT, OWNER, new ObjectId().toHexString())).toBe('')
  })

  test('a member hears what their Bot may use, never the names only an administrator is shown', async () => {
    const said = await lines(MEMBER_BOT, MEMBER)

    expect(said).toMatch(/Connected to this Bot now: "[^"]*papers[^"]*"/u)
    expect(said).not.toContain('billing')
  })

  test('connections that cannot be read, or not in time, keep the name and are told as unread', async () => {
    const app = { dispatch: () => Promise.reject(new Error('unused')), send: sendSpoken }

    try {
      for (const connected of [
        () => Promise.reject(new Error('down')),
        () => new Promise<never>(() => {}),
      ]) {
        setVoiceApp({ ...app, connected })
        const said = await lines(BOT)

        expect(said).toContain('You are the Bot named "Pesquisadora"')
        expect(said).toContain('could not be read just now')
      }
    } finally {
      setVoiceApp({ ...app, connected: voiceConnections })
    }
  })

  test('only the plugins unread: the rest is told, and the plugins are said to be unread', async () => {
    const app = { dispatch: () => Promise.reject(new Error('unused')), send: sendSpoken }
    const down = () => Promise.reject(new Error('down'))
    const none = () => Promise.resolve([])

    expect(await lines(BOT)).not.toContain('Mexerica Plugins of this Bot could not be read')
    try {
      for (const plugins of [
        { given: down, notGiven: none },
        { given: none, notGiven: down },
      ]) {
        setVoiceApp({
          ...app,
          connected: (call, teamId) => voiceConnections(call, teamId, plugins),
        })
        const said = await lines(BOT)

        expect(said).toMatch(/Connected to this Bot now: "[^"]*papers[^"]*"/u)
        expect(said).toMatch(/not connected to this Bot: "[^"]*billing[^"]*"/u)
        expect(said).toContain('Mexerica Plugins of this Bot could not be read just now')
        expect(said).not.toContain('What is connected to this Bot could not be read')
      }
    } finally {
      setVoiceApp({ ...app, connected: voiceConnections })
    }
  })
})
