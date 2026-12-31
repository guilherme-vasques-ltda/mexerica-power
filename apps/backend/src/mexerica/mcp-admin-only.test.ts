import { beforeEach, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useNoBotPacks } from '@/lib/test/no-bot-packs'
import { getAgentCredentialAccess } from '@/routes/agent-sessions/shared'

const SERVER = 'a'.repeat(24)
const roles = new Map<string, string>()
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
        conversations.find((conversation) => conversation.sessionId === sessionId) ?? null,
    }),
  }),
})

const access = (sessionId: string) =>
  getAgentCredentialAccess({ userId: 'owner', sessionId } as never, 'team')

beforeEach(() => {
  roles.clear()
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
