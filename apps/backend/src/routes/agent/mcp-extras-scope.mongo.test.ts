// Whose turn sees the team MCP servers in the `/` menu. Runs when TEST_MONGODB_URI is set.
import '@/routes/agent'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { teamDirectory } from '@/lib/agent/team-directory'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'
import { setTeammatesMcp } from '@/mexerica/mcp-admin-only'

import { resolveMcpExtrasScope } from './mcp-extras-scope'

const TEAM = new ObjectId()
const OWNER = new ObjectId()
const MATE = new ObjectId()
const SERVER = 'a'.repeat(24)
const teamId = TEAM.toHexString()
const owner = OWNER.toHexString()
const mate = MATE.toHexString()

const menu = async (userId: string, sessionId: string) => {
  const c = {
    req: {
      query: (name: string) => (name === 'teamId' ? teamId : undefined),
      header: () => undefined,
    },
    get: (name: string) => (name === 'userId' ? userId : undefined),
  }

  return (await resolveMcpExtrasScope(c as never, userId, sessionId))?.mcpServerIds
}
const conversation = (sessionId: string, extra: object) => ({
  sessionId,
  userId: owner,
  teamId,
  title: sessionId,
  firstMessage: '',
  messageCount: 0,
  createdAt: new Date(),
  lastActiveAt: new Date(),
  ...extra,
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('team MCP servers in the / menu', () => {
  const clean = async () => {
    await agentConversations().deleteMany({ teamId })
    await teams().deleteOne({ _id: TEAM })
    await users().deleteMany({ _id: { $in: [OWNER, MATE] } })
  }

  beforeAll(async () => {
    await connectDb()
    await clean()
    await users().insertMany(
      [OWNER, MATE].map((_id) => ({
        _id,
        email: `${_id.toHexString()}@example.com`,
        createdAt: new Date(),
      })) as never,
    )
    await teams().insertOne({
      _id: TEAM,
      name: 'Acme test team',
      ownerID: OWNER,
      members: [
        { userId: OWNER, role: 'ADMINISTRATOR', joinedAt: new Date() },
        { userId: MATE, role: 'VIEWER', joinedAt: new Date() },
      ],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    await agentConversations().insertMany([
      conversation('mcp-bot', {
        avatar: '07-ada',
        credentialAccess: { mcpServerIds: [SERVER], updatedAt: new Date(), updatedBy: owner },
      }),
      conversation('mcp-task', {
        parentSessionId: 'mcp-bot',
        generalAccess: 'reply',
        participantIds: [mate],
      }),
      conversation('mcp-plain', { avatar: '08-bob' }),
    ] as never)
  })

  afterAll(async () => {
    await clean()
    await closeDb()
  })

  test('a teammate sees them only while the owner lets teammates use them', async () => {
    expect(await menu(owner, 'mcp-task')).toEqual([SERVER])
    expect(await menu(mate, 'mcp-task')).toEqual([])
    await setTeammatesMcp('mcp-bot', owner, teamId, true)
    expect(await menu(mate, 'mcp-task')).toEqual([SERVER])
    await setTeammatesMcp('mcp-bot', owner, teamId, false)
    expect(await menu(mate, 'mcp-task')).toEqual([])
    expect(await menu(owner, 'mcp-task')).toEqual([SERVER])
  })

  test('the owner’s own list says where there is something to share, and what they chose', async () => {
    const mine = async () =>
      new Map(
        (await teamDirectory(teamId, owner))
          .flatMap((member) => member.bots)
          .map((bot) => [bot.sessionId, bot.teammatesMcp]),
      )

    expect(await mine()).toEqual(
      new Map([
        ['mcp-bot', false],
        ['mcp-plain', undefined],
      ]) as never,
    )
    await setTeammatesMcp('mcp-bot', owner, teamId, true)
    expect((await mine()).get('mcp-bot')).toBe(true)
    const role = (value: string) =>
      teams().updateOne({ _id: TEAM, 'members.userId': OWNER }, {
        $set: { 'members.$.role': value },
      } as never)

    await role('EDITOR')
    expect((await mine()).get('mcp-bot')).toBe(true)
    await setTeammatesMcp('mcp-bot', owner, teamId, false)
    expect((await mine()).get('mcp-bot')).toBeUndefined()
    await expect(setTeammatesMcp('mcp-bot', owner, teamId, true)).rejects.toThrow()
    await role('ADMINISTRATOR')
  })
})
