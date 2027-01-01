import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { teamMcpServers } from '@/lib/mcp/team-servers'

import { mongoConnectionPolicyStore } from '../connection-policy-store'
import { collection as policies } from '../connection-policy-read'
import { officialMcpConnections } from '../official-mcp/store'

import { liveServicesDeps, moveServices } from './services-read'

const loja = new ObjectId().toHexString()
const agencia = new ObjectId().toHexString()
const dona = new ObjectId().toHexString()
const agente = new ObjectId().toHexString()
const estoque = new ObjectId()
const alheio = new ObjectId()
const settings = config.mexericaOfficialMcp
const publicUrl = config.agent.publicBackendUrl
const target = `local_${dona}_notebook`
const moving = { sessionId: agente, teamId: loja, userId: dona, runtimeId: `local_${dona}_antigo` }
const selection = {
  offered: async () => ({ exec: false, terminal: false }),
  otherConnections: async () => false,
}

const server = (_id: ObjectId, teamId: string, name: string) => ({
  _id,
  teamId,
  name,
  url: 'https://mcp.example.com/mcp',
  headers: [],
  createdBy: dona,
  createdAt: new Date(),
  updatedAt: new Date(0),
})
const read = (conversation = moving) =>
  moveServices(conversation, target, selection, {
    ...liveServicesDeps,
    enabled: () => true,
    status: async () => null,
    personalSkills: async () => false,
  })
const connections = async (conversation = moving) =>
  (await read(conversation))!.items
    .filter(({ kind }) => kind === 'connection')
    .map(({ name, state, reason }) => [name, state, reason])

describe.skipIf(!process.env.TEST_MONGODB_URI)('Destination services on MongoDB', () => {
  const clear = () =>
    Promise.all([
      agentConversations().deleteMany({ teamId: { $in: [loja, agencia] } }),
      teams().deleteMany({ _id: { $in: [new ObjectId(loja), new ObjectId(agencia)] } }),
      teamMcpServers().deleteMany({ teamId: { $in: [loja, agencia] } }),
      policies().deleteMany({ teamId: loja }),
      officialMcpConnections().deleteMany({ teamId: { $in: [loja, agencia] } }),
    ])

  beforeAll(async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
    )
      throw new Error('Use an isolated nuphos_test database')
    await connectDb()
    config.agent.publicBackendUrl = 'https://api.example.com'
    config.mexericaOfficialMcp = {
      ...settings,
      enabled: true,
      providers: ['confluence'],
      encryptionKey: Buffer.alloc(32, 7).toString('base64'),
    }
  })

  afterAll(async () => {
    config.mexericaOfficialMcp = settings
    config.agent.publicBackendUrl = publicUrl
    await clear()
    await closeDb()
  })

  beforeEach(async () => {
    await clear()
    await teams().insertMany(
      [loja, agencia].map((id) => ({
        _id: new ObjectId(id),
        name: 'Equipe',
        avatarUrl: '',
        ownerID: new ObjectId(dona),
        contactEmails: [],
        members: [{ userId: new ObjectId(dona), role: 'ADMINISTRATOR', joinedAt: new Date(0) }],
        createdAt: new Date(),
        updatedAt: new Date(),
      })) as never,
    )
    await agentConversations().insertOne({
      sessionId: agente,
      userId: dona,
      teamId: loja,
      avatar: 'bot',
      createdAt: new Date(),
      credentialAccess: { mcpServerIds: [estoque.toHexString(), alheio.toHexString()] },
    } as never)
    await teamMcpServers().insertMany([
      server(estoque, loja, 'estoque'),
      server(alheio, agencia, 'segredo-da-agencia'),
    ])
  })

  test("another team's server is never named, and a permission taken away shows at once", async () => {
    expect(await connections()).toEqual([['estoque', 'available', undefined]])
    const before = (await read())!.revision

    await mongoConnectionPolicyStore.save(
      { teamId: loja, botId: agente, connection: `mcp:${estoque.toHexString()}` },
      { mode: 'none', effects: [] },
      0,
      dona,
    )
    expect(await connections()).toEqual([['estoque', 'unavailable', 'not_allowed']])
    expect((await read())!.revision).not.toBe(before)
  })

  test('a team server is not available to an owner who does not administer the team', async () => {
    const before = (await read())!.revision

    await teams().updateOne({ _id: new ObjectId(loja) }, {
      $set: { 'members.0.role': 'MEMBER' },
    } as never)
    expect(await connections()).toEqual([['estoque', 'unavailable', 'not_allowed']])
    expect((await read())!.revision).not.toBe(before)
  })

  test('an official account to sign in again stays on the list', async () => {
    await officialMcpConnections().insertOne({
      _id: new ObjectId(),
      teamId: loja,
      userId: dona,
      provider: 'confluence',
      name: 'Manual da loja',
      membership: 0,
      status: 'reconnect',
      generation: 1,
      clientId: 'client',
      scopes: [],
      botIds: [agente],
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    expect(await connections()).toContainEqual(['Manual da loja', 'unavailable', 'reconnect'])
  })

  test("another team's conversation reads none of these connections", async () => {
    expect(await connections({ ...moving, teamId: agencia })).toEqual([
      [undefined, 'unverified', 'unread'],
      [undefined, 'unverified', 'not_listed'],
    ])
  })
})
