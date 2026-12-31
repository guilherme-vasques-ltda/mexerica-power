// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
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
import { useDb } from '@/lib/test/doubles/db'
import { useGithubHttp } from '@/lib/test/doubles/github-http'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useModels } from '@/lib/test/doubles/models'

import { mongoProjectStore } from '@/mexerica/projects/store'

import { githubInstallationsRoutes } from './github-installations'

import type { AgentConversation } from '@/lib/agent/db'
import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { ProjectDoc } from '@/mexerica/projects/schema'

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
let livePermissions: Record<string, string> = {
  contents: 'write',
  issues: 'write',
  pull_requests: 'write',
  metadata: 'read',
  actions: 'read',
  administration: 'write',
}
let tokenCalls: {
  installationId: number
  permissions?: Record<string, string>
  limit?: unknown
}[] = []

useByosGithub({
  getInstallation: () =>
    Promise.resolve({
      id: INSTALLATION,
      account: { login: 'acme', type: 'Organization', id: 1 },
      repositorySelection: 'all',
      permissions: livePermissions,
      suspendedAt: null,
    }),
  listInstallationRepositories: () =>
    Promise.resolve([
      { id: 11, fullName: 'acme/Site' },
      { id: 12, fullName: 'acme/secret' },
      { id: 13, fullName: 'acme/off' },
    ] as never),
  getInstallationToken: (
    installationId: number,
    permissions?: Record<string, string>,
    limit?: unknown,
  ) => {
    tokenCalls.push({ installationId, permissions, limit })

    return Promise.resolve({
      token: permissions ? 'ghs_team_downscoped' : 'ghs_team',
      expiresAt: new Date(),
    })
  },
})
useIdentity({ getNuphosUserById: () => Promise.resolve(null) })
let placed: Record<string, Record<string, unknown>> = {}
let project: Partial<ProjectDoc> | null = null
const projectReads = spyOn(mongoProjectStore, 'get').mockImplementation(() =>
  Promise.resolve(project as ProjectDoc | null),
)

afterAll(() => projectReads.mockRestore())

let conversationContext: Record<string, unknown> = {
  activeTurnKey: 'exec-1',
  directTurnNonce: 'exec-1',
  activeTurnOrigin: 'user',
  activeTurnHuman: true,
  ownerRequestId: 'msg-1',
}

useDb({ db: () => ({ collection: () => ({ findOne: async () => null }) }) })
useAgentDb({
  getConversationBySessionId: (sessionId: string) =>
    Promise.resolve({
      sessionId,
      userId: MEMBER,
      teamId: TEAM,
      metadata: { source: 'app' },
      claudeCodePreviewContext: conversationContext,
      ...placed[sessionId],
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
  placed = {}
  project = null
  testPrincipal = { sessionId: 'human-session-1' }
  tokenCalls = []
  livePermissions = {
    contents: 'write',
    issues: 'write',
    pull_requests: 'write',
    metadata: 'read',
    actions: 'read',
    administration: 'write',
  }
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
  test('returns the full team App installation token for direct human session calls and resolves personalGithubToken directly', async () => {
    const res = await requestNonConversationToken()

    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      token: 'ghs_team',
      actor: { kind: 'team' },
    })
    expect(tokenCalls.at(-1)?.permissions).toBeUndefined()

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

  test('hands out a downscoped team App token (contents:write + read-only scopes, NEVER issues/pull_requests write or personal fallback) for conversation/runtime callers (MEP-900)', async () => {
    const expectedDownscoped = {
      contents: 'write',
      issues: 'read',
      pull_requests: 'read',
      metadata: 'read',
      actions: 'read',
    }

    for (const req of [
      () => requestToken(),
      () => requestToken({ humanTurn: false, provenance: 'trigger' }),
    ]) {
      const res = await req()

      expect(res.status).toBe(200)
      const body = (await res.json()) as Record<string, unknown>

      expect(body).toMatchObject({
        token: 'ghs_team_downscoped',
        actor: { kind: 'team' },
        downscoped: true,
        permissions: expectedDownscoped,
      })
      expect(tokenCalls.at(-1)?.permissions).toEqual(expectedDownscoped)
      expect((body.permissions as Record<string, string>).administration).toBeUndefined()
    }

    // Dashboard panel JWT and non-human middleware principals also receive ONLY downscoped team App tokens.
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

    expect(panelRes.status).toBe(200)
    expect(await panelRes.json()).toMatchObject({
      token: 'ghs_team_downscoped',
      actor: { kind: 'team' },
      downscoped: true,
      permissions: expectedDownscoped,
    })

    for (const principal of [
      {},
      {
        sessionId: 'human-session-1',
        conversationAgent: { sessionId: 'panel:panel-1', userId: MEMBER },
      },
      { sessionId: 'human-session-1', cliToken: { kind: 'cli' } },
      { sessionId: 'human-session-1', agentRun: true },
    ]) {
      testPrincipal = principal
      const res = await requestNonConversationToken()

      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({
        token: 'ghs_team_downscoped',
        actor: { kind: 'team' },
        downscoped: true,
        permissions: expectedDownscoped,
      })
    }

    // Fails closed with 403 if the installation grants no downscopable contents/read permissions.
    testPrincipal = { sessionId: 'human-session-1' }
    livePermissions = { administration: 'write' }
    const emptyRes = await requestToken()

    expect(emptyRes.status).toBe(403)
    expect(await emptyRes.json()).toMatchObject({
      code: 'github_installation_insufficient_permissions',
    })
  })
})

describe('a conversation in a project', () => {
  const inProject = { mexericaProjectId: 'project-1' }
  const listed = (repos: ProjectDoc['repos'], more: Partial<ProjectDoc> = {}) => {
    project = { visibility: 'team', createdBy: MEMBER, memberIds: [], repos, ...more }
  }
  const outside = async (res: Response) => {
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ code: 'github_repo_outside_project' })
    expect(tokenCalls).toEqual([])
  }

  test('gets a key for the repositories the project lists for Bots, whatever their case', async () => {
    placed = { 'conv-1': inProject }
    listed([
      { fullName: 'acme/site', branch: 'main' },
      { fullName: 'acme/off', branch: 'main', useWithBots: false },
      { fullName: 'other/elsewhere', branch: 'main' },
    ])
    expect((await requestToken()).status).toBe(200)
    expect(tokenCalls.at(-1)?.limit).toEqual({ projectId: 'project-1', repositoryIds: [11] })
  })

  test('a change to the list is in the next key', async () => {
    placed = { 'conv-1': inProject }
    listed([{ fullName: 'acme/site', branch: 'main' }])
    await requestToken()
    listed([{ fullName: 'acme/secret', branch: 'main' }])
    await requestToken()
    expect(tokenCalls.map((call) => call.limit)).toEqual([
      { projectId: 'project-1', repositoryIds: [11] },
      { projectId: 'project-1', repositoryIds: [12] },
    ])
  })

  test('an empty list, a project that is gone or one its owner no longer sees gives no key', async () => {
    placed = { 'conv-1': inProject }
    listed([])
    await outside(await requestToken())
    listed([{ fullName: 'acme/off', branch: 'main', useWithBots: false }])
    await outside(await requestToken())
    project = null
    await outside(await requestToken())
    listed([{ fullName: 'acme/site', branch: 'main' }], { visibility: 'private', createdBy: 'x' })
    await outside(await requestToken())
  })

  test('a task it opened keeps the limit, and one of someone else’s does not lend its own', async () => {
    placed = { 'conv-1': { parentSessionId: 'bot-1' }, 'bot-1': inProject }
    listed([{ fullName: 'acme/site', branch: 'main' }])
    await requestToken()
    expect(tokenCalls.at(-1)?.limit).toEqual({ projectId: 'project-1', repositoryIds: [11] })
    placed['bot-1'] = { ...inProject, userId: 'someone-else' }
    await requestToken()
    expect(tokenCalls.at(-1)?.limit).toBeUndefined()
  })

  test('lists only its repositories and reads no other through the server', async () => {
    placed = { 'conv-1': inProject }
    listed([{ fullName: 'acme/site', branch: 'main' }])
    testPrincipal = { conversationAgent: { sessionId: 'conv-1', userId: MEMBER } }
    const at = (path: string) =>
      app.request(`/teams/${TEAM}/github-installations/${String(INSTALLATION)}${path}`)
    const { repositories } = (await (await at('/repositories')).json()) as {
      repositories: { id: number }[]
    }

    expect(repositories.map((repo) => repo.id)).toEqual([11])
    await outside(await at('/repositories/acme/secret/pulls'))
    await outside(await at('/repositories/acme/secret/actions/runs'))
  })
})
