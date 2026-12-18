import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { teamMcpServers } from '@/lib/mcp/team-servers'

import { mcpConnectionIcons } from './mcp-connection-icons'

import type { NuphosTeam } from '@/lib/identity'

const team = new ObjectId().toHexString()
const otherTeam = new ObjectId().toHexString()
const admin = new ObjectId().toHexString()
const editor = new ObjectId().toHexString()
const icons = `/teams/${team}/mcp-connection-icons`
const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
let app: typeof import('@/index-app').app

if (mongoEnabled) {
  const { useIdentity } = await import('@/lib/test/doubles/identity')
  const role = (userId: string) => (userId === admin ? 'ADMINISTRATOR' : 'EDITOR')

  useIdentity({
    authenticateToken: (token: string) =>
      Promise.resolve(
        [admin, editor].includes(token)
          ? { user: { id: token, email: 'fixture@example.com', name: 'Fixture' } }
          : null,
      ),
    getTeamMembership: (userId, teamId) =>
      Promise.resolve(teamId === team ? { role: role(userId) } : null),
    getMyTeams: (userId) => Promise.resolve([{ id: team, role: role(userId) } as NuphosTeam]),
  })
  app = (await import('@/index-app')).app
}

function png(side: number): string {
  const bytes = Buffer.alloc(24)

  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes)
  bytes.write('IHDR', 12, 'latin1')
  bytes.writeUInt32BE(side, 16)
  bytes.writeUInt32BE(side, 20)

  return `data:image/png;base64,${bytes.toString('base64')}`
}

const request = (path: string, method = 'GET', body?: object, user = admin) =>
  app.request(path, {
    method,
    headers: { Authorization: `Bearer ${user}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

async function addServer(teamId: string, name: string) {
  const now = new Date()
  const { insertedId } = await teamMcpServers().insertOne({
    _id: new ObjectId(),
    teamId,
    name,
    url: 'https://mcp.example.com/mcp',
    headers: [],
    createdBy: admin,
    createdAt: now,
    updatedAt: now,
  })

  return insertedId.toHexString()
}

describe.skipIf(!mongoEnabled)('custom MCP connection icons', () => {
  beforeAll(async () => {
    await connectDb()
  })
  afterAll(async () => {
    await teamMcpServers().deleteMany({ teamId: { $in: [team, otherTeam] } })
    await mcpConnectionIcons().deleteMany({ teamId: { $in: [team, otherTeam] } })
    await closeDb()
  })

  test('an administrator sets, reads and removes the icon of a team server', async () => {
    const server = await addServer(team, 'agenda')

    expect(await (await request(icons)).json()).toEqual({ version: 1, icons: [] })
    expect((await request(`${icons}/${server}`, 'PUT', { image: png(64) })).status).toBe(204)
    expect(await (await request(icons)).json()).toEqual({
      version: 1,
      icons: [{ serverId: server, image: png(64) }],
    })
    expect((await request(`${icons}/${server}`, 'DELETE')).status).toBe(204)
    expect(await (await request(icons)).json()).toEqual({ version: 1, icons: [] })
  })

  test('a bad image, another team server or a non-administrator is refused', async () => {
    const server = await addServer(team, 'wiki')
    const foreign = await addServer(otherTeam, 'wiki')
    const svg = `data:image/svg+xml;base64,${Buffer.from('<svg/>').toString('base64')}`

    expect((await request(`${icons}/${server}`, 'PUT', { image: svg })).status).toBe(400)
    expect((await request(`${icons}/${server}`, 'PUT', { image: png(512) })).status).toBe(400)
    expect((await request(`${icons}/${foreign}`, 'PUT', { image: png(64) })).status).toBe(404)
    expect((await request(`${icons}/not-an-id`, 'PUT', { image: png(64) })).status).toBe(404)
    expect((await request(icons, 'GET', undefined, editor)).status).toBe(403)
    expect((await request(`${icons}/${server}`, 'PUT', { image: png(64) }, editor)).status).toBe(
      403,
    )
  })

  test('the icon of a removed server is no longer listed and goes away', async () => {
    const server = await addServer(team, 'estoque')

    await request(`${icons}/${server}`, 'PUT', { image: png(32) })
    await teamMcpServers().deleteOne({ _id: new ObjectId(server) })
    const listed = (await (await request(icons)).json()) as { icons: { serverId: string }[] }

    expect(listed.icons.map(({ serverId }) => serverId)).not.toContain(server)
    expect(await mcpConnectionIcons().countDocuments({ serverId: server })).toBe(0)
  })
})
