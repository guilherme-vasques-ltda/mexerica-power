// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { mintDashboardPanelToken } from '@/lib/dashboards/panel-principal'
import { AppError } from '@/lib/errors'
import { personalGithubToken } from '@/lib/personal-credentials'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useByosAccount } from '@/lib/test/doubles/byos-account'
import { useByosGithub } from '@/lib/test/doubles/byos-github'
import { useByosSecrets } from '@/lib/test/doubles/byos-secrets'
import { useGithubHttp } from '@/lib/test/doubles/github-http'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useModels } from '@/lib/test/doubles/models'

import { githubInstallationsRoutes } from './github-installations'

import type { AgentConversation } from '@/lib/agent/db'
import type { EncryptedSecret } from '@/lib/byos/secrets'

// The token route runs against the real Personal Credential handout; only
// GitHub's HTTP API, storage and the team App token are doubles.
const TEAM = new ObjectId().toHexString()
const INSTALLATION = 7
const MEMBER = 'member-1'

let installations: () => Response

useGithubHttp({
  githubFetch: (url: string) =>
    Promise.resolve(
      url.includes('/user/installations') ? installations() : new Response(null, { status: 404 }),
    ),
})
useByosAccount({
  findGithubInstallation: () =>
    Promise.resolve({ installationId: INSTALLATION, accountLogin: 'acme' } as never),
})
useByosGithub({
  getInstallationToken: () => Promise.resolve({ token: 'ghs_team', expiresAt: new Date() }),
})
useIdentity({ getNuphosUserById: () => Promise.resolve(null) })
let conversationContext: Record<string, unknown> = {
  activeTurnKey: 'exec-1',
  directTurnNonce: 'exec-1',
  activeTurnOrigin: 'user',
  activeTurnHuman: true,
  ownerRequestId: 'msg-1',
}

useAgentDb({
  getConversationBySessionId: (sessionId: string) =>
    Promise.resolve({
      sessionId,
      userId: MEMBER,
      teamId: TEAM,
      metadata: { source: 'app' },
      claudeCodePreviewContext: conversationContext,
    } as unknown as AgentConversation),
  credentialSource: (conversation: unknown) => Promise.resolve(conversation),
})
useByosSecrets({
  decryptGithubSecret: (envelope: EncryptedSecret) =>
    (envelope as unknown as { plaintext: string }).plaintext,
})
useModels({
  personalCredentials: () => ({
    find: () => ({
      toArray: () =>
        Promise.resolve([
          {
            _id: new ObjectId(),
            userId: MEMBER,
            provider: 'github',
            login: 'octocat',
            encryptedAccessToken: { plaintext: 'ghu_member' },
            accessTokenExpiresAt: null,
          },
        ]),
    }),
  }),
})

const app = new Hono()
let testPrincipal: Record<string, unknown> = { sessionId: 'human-session-1' }

app.use('/teams/:teamId/*', async (c, next) => {
  c.set('teamId' as never, c.req.param('teamId'))
  c.set('teamRole' as never, 'ADMINISTRATOR')
  c.set('userId' as never, MEMBER)
  for (const [k, v] of Object.entries(testPrincipal)) c.set(k as never, v as never)
  await next()
})
app.route('/teams/:teamId/github-installations', githubInstallationsRoutes)
app.onError((err, c) =>
  err instanceof AppError
    ? c.json({ code: err.code, message: err.message }, err.status as 400)
    : c.text('boom', 500),
)

async function requestToken(
  overrides: { humanTurn?: boolean; provenance?: 'owner_direct' | 'trigger'; req?: string } = {},
) {
  const authorization = `Bearer ${await mintPreviewMcpToken({
    apiOrigin: 'https://unit-test.invalid',
    userId: MEMBER,
    sessionId: 'conv-1',
    teamId: TEAM,
    humanTurn: overrides.humanTurn ?? true,
    provenance: overrides.provenance ?? 'owner_direct',
    ownerRequestId: overrides.req ?? 'exec-1',
  })}`

  return app.request(`/teams/${TEAM}/github-installations/${String(INSTALLATION)}/token`, {
    headers: { Authorization: authorization },
  })
}

function requestNonConversationToken() {
  return app.request(`/teams/${TEAM}/github-installations/${String(INSTALLATION)}/token`, {
    headers: { Authorization: 'Bearer user-session-jwt' },
  })
}

beforeEach(() => {
  testPrincipal = { sessionId: 'human-session-1' }
  conversationContext = {
    activeTurnKey: 'exec-1',
    directTurnNonce: 'exec-1',
    activeTurnOrigin: 'user',
    activeTurnHuman: true,
    ownerRequestId: 'msg-1',
  }
  installations = () => Response.json({ installations: [{ id: INSTALLATION }] })
})

describe('GET /github-installations/:id/token for a member with a Personal Credential', () => {
  test('returns the team App installation token for non-conversation user calls and resolves personalGithubToken directly', async () => {
    const res = await requestNonConversationToken()

    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      token: 'ghs_team',
      actor: { kind: 'team' },
    })

    // Server-side personalGithubToken helper resolves the member's personal token when GitHub lists the installation.
    await expect(personalGithubToken(MEMBER, INSTALLATION)).resolves.toMatchObject({
      token: 'ghu_member',
      login: 'octocat',
    })
  })

  test('personalGithubToken fails instead of falling back when GitHub refuses the lookup', async () => {
    // What GitHub answers once the member's hourly REST quota, shared by every
    // token of that user, runs out.
    installations = () =>
      Response.json(
        { message: 'API rate limit exceeded for user ID 1.' },
        { status: 403, headers: { 'X-RateLimit-Remaining': '0' } },
      )

    await expect(personalGithubToken(MEMBER, INSTALLATION)).rejects.toMatchObject({
      status: 403,
      message: expect.stringContaining('API rate limit exceeded'),
    })
  })

  test('blocks raw GitHub token handouts for ALL conversation runtime turns (direct and automated) (MEP-900)', async () => {
    const direct = await requestToken()

    expect(direct.status).toBe(403)
    expect(await direct.json()).toMatchObject({ code: 'provenance_stamp_required' })

    const automated = await requestToken({ humanTurn: false, provenance: 'trigger' })

    expect(automated.status).toBe(403)
    expect(await automated.json()).toMatchObject({ code: 'provenance_stamp_required' })

    // After clearConversationPreviewTurn unsets activeTurnKey/directTurnNonce/ownerRequestId, pre-end JWT is blocked.
    conversationContext = {}
    const afterTurnEnd = await requestToken()

    expect(afterTurnEnd.status).toBe(403)
    expect(await afterTurnEnd.json()).toMatchObject({ code: 'provenance_stamp_required' })

    // After unsigned/channel steer clears ownerRequestId/directTurnNonce, JWT is blocked.
    conversationContext = {
      activeTurnKey: 'exec-1',
      activeTurnOrigin: 'user',
      activeTurnHuman: true,
    }
    const afterSteer = await requestToken()

    expect(afterSteer.status).toBe(403)
    expect(await afterSteer.json()).toMatchObject({ code: 'provenance_stamp_required' })

    // Dashboard panel JWT and non-human middleware principals (conversationAgent/cliToken/agentRun/no sessionId) are blocked.
    const panelJwt = mintDashboardPanelToken({
      teamId: TEAM,
      panelId: new ObjectId().toHexString(),
      userId: new ObjectId().toHexString(),
      ttlSec: 60,
    })
    const panelRes = await app.request(
      `/teams/${TEAM}/github-installations/${String(INSTALLATION)}/token`,
      { headers: { Authorization: `Bearer ${panelJwt}` } },
    )

    expect(panelRes.status).toBe(403)
    expect(await panelRes.json()).toMatchObject({ code: 'provenance_stamp_required' })

    for (const principal of [
      {},
      { sessionId: 'human-session-1', conversationAgent: { sessionId: 'panel:panel-1' } },
      { sessionId: 'human-session-1', cliToken: { kind: 'cli' } },
      { sessionId: 'human-session-1', agentRun: true },
    ]) {
      testPrincipal = principal
      const res = await requestNonConversationToken()

      expect(res.status).toBe(403)
      expect(await res.json()).toMatchObject({ code: 'provenance_stamp_required' })
    }
  })
})
