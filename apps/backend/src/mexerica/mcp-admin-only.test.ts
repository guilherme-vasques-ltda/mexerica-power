import { beforeEach, expect, test } from 'bun:test'

import { options } from '@/lib/test/credential-options-fixture'
import { useCredentialOptions } from '@/lib/test/doubles/credential-options'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useNoBotPacks } from '@/lib/test/no-bot-packs'
import { getAgentCredentialAccess } from '@/routes/agent-sessions/shared'

import { teamMcpLeftOut } from './mcp-admin-only'

const SERVER = 'a'.repeat(24)
const roles = new Map<string, string>()
const bot: { teammatesMcp?: boolean } = {}
const conversations = [
  {
    sessionId: 'bot',
    userId: 'owner',
    teamId: 'team',
    credentialAccess: { mcpServerIds: [SERVER], linearWorkspaceIds: ['workspace'] },
  },
  { sessionId: 'task', userId: 'owner', teamId: 'team', parentSessionId: 'bot' },
]

useNoBotPacks()
// What the teammate's own lists allow: nothing.
useCredentialOptions({
  getAgentCredentialOptions: async () => ({ ...options, linearWorkspaces: [] }),
})
useIdentity({
  getTeamMembership: async (userId: string) => {
    const role = roles.get(userId)

    return (role ? { role } : null) as never
  },
})
useDb({
  db: () => ({
    collection: () => ({
      findOne: async ({ sessionId }: { sessionId?: string }) =>
        conversations
          .map((one) => (one.sessionId === 'bot' ? { ...one, ...bot } : one))
          .find((conversation) => conversation.sessionId === sessionId) ?? null,
    }),
  }),
})

const access = (sessionId: string) =>
  getAgentCredentialAccess({ userId: 'owner', sessionId } as never, 'team')

beforeEach(() => {
  roles.clear()
  delete bot.teammatesMcp
})

test('team MCP servers follow the owner’s role on every request, in a Bot and its Task', async () => {
  for (const sessionId of ['bot', 'task']) {
    for (const [role, expected] of [
      ['ADMINISTRATOR', [SERVER]],
      ['EDITOR', []],
      ['VIEWER', []],
      ['ADMINISTRATOR', [SERVER]],
    ] as const) {
      roles.set('owner', role)
      const { mcpServerIds, linearWorkspaceIds } = await access(sessionId)

      expect([sessionId, role, mcpServerIds]).toEqual([sessionId, role, [...expected]])
      expect(linearWorkspaceIds).toEqual(['workspace'])
    }
    roles.delete('owner')
    expect((await access(sessionId)).mcpServerIds).toEqual([])
  }
})

const teammate = (sessionId: string) =>
  getAgentCredentialAccess(
    { userId: 'mate', conversationOwnerUserId: 'owner', sessionId } as never,
    'team',
  )

test('a teammate’s turn has them only while the owner lets teammates use them', async () => {
  roles.set('owner', 'ADMINISTRATOR')
  for (const role of ['ADMINISTRATOR', 'EDITOR', 'VIEWER']) {
    roles.set('mate', role)
    delete bot.teammatesMcp
    expect((await teammate('task')).mcpServerIds).toEqual([])
    bot.teammatesMcp = true
    const access = await teammate('task')

    expect(access.mcpServerIds).toEqual([SERVER])
    // Nothing else of the owner's comes with it.
    expect(access.linearWorkspaceIds ?? []).toEqual([])
  }
  roles.delete('mate')
  expect((await teammate('task')).mcpServerIds).toEqual([])
  roles.set('mate', 'EDITOR')
  roles.set('owner', 'EDITOR')
  expect((await teammate('task')).mcpServerIds).toEqual([])
})

test('the Agent hears why a turn goes without them', async () => {
  const why = (source: object, sender?: string) => teamMcpLeftOut(source, 'team', 'owner', sender)

  roles.set('owner', 'ADMINISTRATOR').set('mate', 'EDITOR')
  expect(await why({})).toBeNull()
  expect(await why({}, 'mate')).toContain('turn it on in the settings of the Agent')
  expect(await why({ teammatesMcp: true }, 'mate')).toBeNull()
  roles.set('owner', 'EDITOR')
  expect(await why({ teammatesMcp: true }, 'mate')).toContain('not a team administrator now')
})
