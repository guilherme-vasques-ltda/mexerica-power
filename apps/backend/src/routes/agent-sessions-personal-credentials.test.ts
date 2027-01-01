// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { noPlanFirst, usePlanFirst } from '@/lib/test/doubles/plan-first'
import { useAgentsIdentity } from '@/lib/test/doubles/agents-identity'
import { useByosSecrets } from '@/lib/test/doubles/byos-secrets'
import { useCredentialOptions } from '@/lib/test/doubles/credential-options'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useModels } from '@/lib/test/doubles/models'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { agentSessions } from '@/routes/agent-sessions'

import type { EncryptedSecret } from '@/lib/byos/secrets'

usePlanFirst(noPlanFirst)

useReservedBoundary(noReservedBots)

// get_credential vends a Personal credential's `credentialPath` by dispatching it into
// this router under /:sessionId/teams/:teamId. These tests send that request through
// the real router and the real handout, so a path with no route here (the 404 of
// #6107) fails them. Only the stores and the team-member lookup are doubled.

useTokenRevocation({ isTokenRevoked: async () => false, inheritRevocation: async () => false })

type Doc = Record<string, unknown>

const fakeSeal = (plaintext: string) => ({ plaintext }) as unknown as EncryptedSecret
const grant = (userId: string, provider: string, token: string): Doc => ({
  userId,
  provider,
  login: `${userId}-${provider}`,
  encryptedAccessToken: fakeSeal(token),
  accessTokenExpiresAt: new Date(Date.now() + 60 * 60_000),
  createdAt: new Date(),
  updatedAt: new Date(),
})
const saved = [grant('owner', 'github', 'owner-gh'), grant('teammate', 'github', 'teammate-gh')]

const matches = (doc: Doc, filter: Doc) =>
  Object.entries(filter).every(([key, value]) => doc[key] === value)

useModels({
  personalCredentials: () => ({
    findOne: (filter: Doc) => Promise.resolve(saved.find((doc) => matches(doc, filter)) ?? null),
    find: (filter: Doc) => ({
      toArray: () => Promise.resolve(saved.filter((doc) => matches(doc, filter))),
    }),
  }),
})
useByosSecrets({
  decryptGithubSecret: (envelope: EncryptedSecret) => (envelope as never as Doc).plaintext,
})
useIdentity({
  getNuphosUserById: async () => ({ name: 'Owner', email: 'owner@example.com' }),
  // Membership has its own suite: the owner and the teammate are both members.
  getTeamMembership: async (_userId: string, teamId: string) => ({
    role: 'MEMBER',
    team: { id: teamId, name: 'Acme' },
  }),
})
useAgentsIdentity({
  verifyAgentForActor: async (
    userId: string,
    conversationOwnerUserId: string,
    sessionId: string,
  ) => ({
    userId,
    sessionId,
    conversationOwnerUserId,
  }),
})

// The owner has connected GitHub; every other kind of credential is offered as none.
useCredentialOptions({
  getAgentCredentialOptions: async () =>
    new Proxy({ personalCredentials: [{ provider: 'github' }] } as Record<string, unknown>, {
      get: (target, key: string) => target[key] ?? [],
    }) as never,
})

let conversation: { userId: string; credentialAccess?: Doc } | null = null

useAgentDb({
  getConversationBySessionId: async () =>
    conversation
      ? {
          teamId: TEAM,
          claudeCodePreviewContext: {
            activeTurnKey: 'owner-req-1',
            directTurnNonce: 'owner-req-1',
            activeTurnOrigin: 'user',
            activeTurnHuman: true,
            ownerRequestId: 'msg-1',
          },
          ...conversation,
        }
      : null,
})

const TEAM = '64b000000000000000000001'
const OTHER_TEAM = '64b000000000000000000002'
const selectGithub = () => {
  conversation = { userId: 'owner', credentialAccess: { personalCredentialIds: ['github'] } }
}

const turn = (actor: string, overrides: { sessionId?: string; teamId?: string } = {}) =>
  mintPreviewMcpToken({
    apiOrigin: 'https://unit-test.invalid',
    userId: actor,
    conversationOwnerUserId: 'owner',
    sessionId: overrides.sessionId ?? 'conv-1',
    teamId: overrides.teamId ?? TEAM,
    humanTurn: true,
    ...(actor === 'owner'
      ? { provenance: 'owner_direct' as const, ownerRequestId: 'owner-req-1' }
      : {}),
  })

// The path get_credential dispatches for `personal` / `github` (credential-hints.ts).
const vend = (token: string, path = `/conv-1/teams/${TEAM}/personal-credentials/github/token`) =>
  agentSessions.request(path, { headers: { Authorization: `Bearer ${token}` } })

describe('Personal credentials on the agent-session mount', () => {
  test('raw write bearer token handouts are always blocked for conversation runtimes (MEP-900)', async () => {
    selectGithub()
    const res = await vend(await turn('owner'))

    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ error: { code: 'provenance_stamp_required' } })
  })

  test('an All selection stored before the credential was connected reaches provenance gate instead of selection error', async () => {
    conversation = {
      userId: 'owner',
      credentialAccess: { allCredentials: true, personalCredentialIds: [] },
    }
    const res = await vend(await turn('owner'))

    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ error: { code: 'provenance_stamp_required' } })
  })

  test('a non-owner human participant is refused', async () => {
    selectGithub()
    const res = await vend(await turn('teammate'))

    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ error: { code: 'personal_credential_owner_only' } })
  })

  test('a provider the conversation did not select is refused', async () => {
    conversation = { userId: 'owner', credentialAccess: { personalCredentialIds: ['linear'] } }
    const res = await vend(await turn('owner'))

    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ error: { code: 'personal_credential_not_selected' } })
  })

  test('a token for another session or team is refused', async () => {
    selectGithub()
    expect((await vend(await turn('owner', { sessionId: 'conv-2' }))).status).toBe(403)
    expect((await vend(await turn('owner', { teamId: OTHER_TEAM }))).status).toBe(403)
  })
})
