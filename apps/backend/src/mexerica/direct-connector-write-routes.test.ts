// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { clearConversationPreviewTurn } from '@/lib/agent/db/conversations-runtime'
import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { OpenAbRpcError } from '@/lib/claude-code-preview/openab-acp-errors'
import { steerNotInjected, steerRejected } from '@/lib/claude-code-preview/steer-refusal'
import { AppError } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useByosAccount } from '@/lib/test/doubles/byos-account'
import { useByosGithub } from '@/lib/test/doubles/byos-github'
import { useByosSecrets } from '@/lib/test/doubles/byos-secrets'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useModels } from '@/lib/test/doubles/models'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { linearScoped } from '@/routes/agent-sessions/issue-trackers'
import { handOutLinearToken, queryBindingGraphql } from '@/routes/linear-workspaces/graphql'
import { personalCredentialTokenRoutes } from '@/routes/personal-credential-handouts'
import { conversationTeamApiRoute } from '@/routes/teams/conversation-api-routes'
import {
  dispatchConversationTeamApi,
  requireUserOrConversationAuth,
} from '@/routes/teams/conversation-auth'

import { resolveConnectorProvenance } from './connector-provenance'
import { deliverFencedSteer, prepareExecutionBoundSteer } from './connector-provenance-steer'
import { mongoProjectStore } from './projects/store'

import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { ProjectDoc } from './projects/schema'

useReservedBoundary(noReservedBots)

useTokenRevocation({
  isTokenRevoked: () => Promise.resolve(false),
  inheritRevocation: () => Promise.resolve(false),
})

const TEAM = '64b000000000000000000099'
const fakeSeal = (plaintext: string) => ({ plaintext }) as unknown as EncryptedSecret

type Doc = Record<string, unknown>

const saved: Doc[] = []
const previousLinearFlag = process.env.MEXERICA_LINEAR
const matches = (doc: Doc, filter: Doc) => Object.entries(filter).every(([k, v]) => doc[k] === v)

const unsetCalls: { filter: unknown; update: unknown }[] = []

useDb({
  db: () => ({
    collection: (name: string) => ({
      findOne: () => Promise.resolve(name === 'agent_conversations' ? conversation : null),
      find: () => ({ toArray: () => Promise.resolve([]) }),
      updateOne: (filter: unknown, update: unknown) => {
        unsetCalls.push({ filter, update })

        return Promise.resolve({ modifiedCount: 1 })
      },
    }),
  }),
})
useModels({
  personalCredentials: () => ({
    findOne: (filter: Doc) => Promise.resolve(saved.find((d) => matches(d, filter)) ?? null),
    find: (filter: Doc) => ({
      toArray: () => Promise.resolve(saved.filter((d) => matches(d, filter))),
    }),
  }),
  teamByosBindings: () => ({
    findOne: () =>
      Promise.resolve({
        _id: new ObjectId('64b000000000000000000077'),
        teamId: new ObjectId(TEAM),
        kind: 'linear_workspace',
        workspaceId: 'ws-1',
        workspaceName: 'Acme Linear',
        organizationUrlKey: 'acme',
        scope: 'read write',
        googleOAuthClient: { clientId: 'cid', encryptedClientSecret: fakeSeal('sec') },
      }),
  }),
})
let linearBindingAllowList: string[] | undefined
let linearBindingMode: 'team' | 'private' | undefined
let githubBindingAllowList: string[] | undefined
let membershipRole = 'EDITOR'

useByosAccount({
  findLinearWorkspace: () =>
    Promise.resolve({
      id: new ObjectId('64b000000000000000000077'),
      _id: new ObjectId('64b000000000000000000077'),
      teamId: new ObjectId(TEAM),
      workspaceId: 'ws-1',
      workspaceName: 'Acme Linear',
      organizationUrlKey: 'acme',
      scope: 'read write',
      encryptedAccessToken: fakeSeal('team-lin-tok'),
      accessTokenExpiresAt: new Date(Date.now() + 60 * 60_000),
      ...(linearBindingAllowList || linearBindingMode
        ? {
            access: {
              ...(linearBindingMode ? { mode: linearBindingMode } : {}),
              ...(linearBindingAllowList ? { memberAllowList: linearBindingAllowList } : {}),
            },
          }
        : {}),
    } as never),
  findGithubInstallation: (_teamId: unknown, installationId: number) =>
    Promise.resolve(
      installationId === 77
        ? ({
            _id: new ObjectId('64b000000000000000000088'),
            teamId: new ObjectId(TEAM),
            installationId: 77,
            accountLogin: 'acme',
            ...(githubBindingAllowList
              ? { access: { memberAllowList: githubBindingAllowList } }
              : {}),
          } as never)
        : null,
    ),
})
let githubInstallPermissions: Record<string, string> = {
  contents: 'write',
  issues: 'write',
  pull_requests: 'write',
  metadata: 'read',
}
let githubTokenCalls: {
  installationId: number
  permissions?: Record<string, string>
  limit?: { projectId: string; repositoryIds: number[] }
}[] = []

useByosGithub({
  getInstallation: () =>
    Promise.resolve({
      id: 77,
      account: { login: 'acme', type: 'Organization', id: 1 },
      repositorySelection: 'selected',
      permissions: githubInstallPermissions,
      suspendedAt: null,
    }),
  getInstallationToken: (
    installationId: number,
    permissions?: Record<string, string>,
    limit?: { projectId: string; repositoryIds: number[] },
  ) => {
    githubTokenCalls.push({ installationId, permissions, ...(limit ? { limit } : {}) })

    return Promise.resolve({
      token: permissions ? 'ghs_team_install_readonly' : 'ghs_team_install_tok',
      expiresAt: new Date(Date.now() + 3600_000),
    })
  },
  listInstallationRepositories: () =>
    Promise.resolve([
      { id: 1, fullName: 'acme/app' },
      { id: 2, fullName: 'acme/other' },
    ] as never),
})
useByosSecrets({
  decryptGithubSecret: (e: EncryptedSecret) => (e as unknown as { plaintext: string }).plaintext,
  decryptLinearSecret: (e: EncryptedSecret) => (e as unknown as { plaintext: string }).plaintext,
})
const OWNER_OID = '64b000000000000000000011'
const TEAMMATE_OID = '64b000000000000000000022'

useIdentity({
  getNuphosUserById: (id: string) =>
    Promise.resolve(
      id === 'teammate' || id === TEAMMATE_OID
        ? { id, name: 'Bob [Admin]', email: 'bob@acme.test', username: 'bob' }
        : { id, name: 'Owner', email: 'owner@acme.test', username: 'owner' },
    ),
  getTeamMembership: (_userId: string, teamId: string) =>
    Promise.resolve({ role: membershipRole, team: { id: teamId, name: 'Acme' } }),
})

let conversation: Doc | null = null
let readConversationError: Error | null = null

useAgentDb({
  getConversationBySessionId: () =>
    readConversationError ? Promise.reject(readConversationError) : Promise.resolve(conversation),
  credentialSource: (conv: unknown) => Promise.resolve(conv),
  agentConversations: () => ({
    findOne: () => Promise.resolve(conversation),
    updateOne: (filter: Doc, update: unknown) => {
      unsetCalls.push({ filter, update })
      const wantedKey = filter['claudeCodePreviewContext.activeTurnKey']
      const liveKey = (conversation?.claudeCodePreviewContext as Doc | undefined)?.activeTurnKey
      const matchedCount = wantedKey !== undefined && wantedKey !== liveKey ? 0 : 1

      return Promise.resolve({ matchedCount, modifiedCount: matchedCount })
    },
  }),
})

let nextFetchStatus = 200
let nextFetchHandler: ((url: string, init?: RequestInit) => Promise<Response>) | null = null
const upstreamCalls: {
  url: string
  method: string
  auth: string | null
  redirect: RequestInit['redirect']
  hasSignal: boolean
  body: unknown
}[] = []
const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(((
  input: string | URL | Request,
  init?: RequestInit,
) => {
  const url = String(input instanceof Request ? input.url : input)
  const headers = new Headers(init?.headers)
  const status = nextFetchStatus
  const handler = nextFetchHandler

  nextFetchStatus = 200
  nextFetchHandler = null
  upstreamCalls.push({
    url,
    method: init?.method ?? 'GET',
    auth: headers.get('authorization'),
    redirect: init?.redirect,
    hasSignal: Boolean(init?.signal),
    body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : null,
  })
  if (handler) return handler(url, init)
  if (status >= 300 && status < 400) {
    return Promise.resolve(
      new Response(null, { status, headers: { Location: 'https://evil.test' } }),
    )
  }

  return Promise.resolve(Response.json({ id: 'upstream-1', ok: true }, { status }))
}) as unknown as typeof fetch)

const prevDirectOAuth = config.byos.mexericaGoogleDirectOAuth

config.byos.mexericaGoogleDirectOAuth = true

afterAll(() => {
  config.byos.mexericaGoogleDirectOAuth = prevDirectOAuth
  if (previousLinearFlag === undefined) delete process.env.MEXERICA_LINEAR
  else process.env.MEXERICA_LINEAR = previousLinearFlag
  fetchSpy.mockRestore()
})

const app = new Hono()

app.onError((error, c) =>
  error instanceof AppError
    ? c.json({ code: error.code, message: error.message }, error.status as 400)
    : c.json({ code: 'internal' }, 500),
)
app.route('/personal-credentials', personalCredentialTokenRoutes)

const grant = (provider: string, token: string, extra: Doc = {}): Doc => ({
  _id: new ObjectId(),
  userId: 'owner',
  provider,
  login: `owner-${provider}`,
  encryptedAccessToken: fakeSeal(token),
  encryptedRefreshToken: fakeSeal(`refresh-${token}`),
  accessTokenExpiresAt: new Date(Date.now() + 60 * 60_000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ...extra,
})

const directToken = () =>
  mintPreviewMcpToken({
    apiOrigin: 'https://unit-test.invalid',
    userId: 'owner',
    conversationOwnerUserId: 'owner',
    sessionId: 'conv-direct',
    teamId: TEAM,
    humanTurn: true,
    provenance: 'owner_direct',
    ownerRequestId: 'req-direct-1',
  })

const automatedToken = (actor = 'owner') =>
  mintPreviewMcpToken({
    apiOrigin: 'https://unit-test.invalid',
    userId: actor,
    conversationOwnerUserId: 'owner',
    sessionId: 'conv-direct',
    teamId: TEAM,
    humanTurn: false,
    provenance: 'trigger',
  })

const post = (path: string, token: string, body: unknown) =>
  app.request(`/personal-credentials${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

beforeEach(() => {
  process.env.MEXERICA_LINEAR = 'off'
  upstreamCalls.length = 0
  githubTokenCalls = []
  githubInstallPermissions = {
    contents: 'write',
    issues: 'write',
    pull_requests: 'write',
    metadata: 'read',
  }
  nextFetchStatus = 200
  nextFetchHandler = null
  linearBindingAllowList = undefined
  githubBindingAllowList = undefined
  membershipRole = 'EDITOR'
  readConversationError = null
  config.byos.mexericaGoogleDirectOAuth = true
  saved.splice(
    0,
    saved.length,
    grant('github', 'gh-tok'),
    grant('linear', 'lin-tok'),
    grant('gmail', 'gm-tok', { teamId: TEAM }),
  )
  conversation = {
    sessionId: 'conv-direct',
    userId: 'owner',
    teamId: TEAM,
    metadata: { source: 'app' },
    claudeCodePreviewContext: {
      activeTurnKey: 'req-direct-1',
      directTurnNonce: 'req-direct-1',
      activeTurnOrigin: 'user',
      activeTurnHuman: true,
      ownerRequestId: 'msg-1',
    },
    credentialAccess: { personalCredentialIds: ['github', 'linear', 'gmail'] },
  }
})

describe('direct server-side connector write routes (MEP-900)', () => {
  test('POST /gmail/send stamps MIME on non-direct turns and leaves owner_direct unstamped', async () => {
    const autoRes = await post('/gmail/send', await automatedToken('teammate'), {
      to: 'recipient@acme.test',
      subject: 'Update',
      body: 'Hello team',
    })

    expect(autoRes.status).toBe(200)
    expect(upstreamCalls).toHaveLength(1)
    const sent = upstreamCalls[0]!

    expect(sent.url).toBe('https://gmail.googleapis.com/gmail/v1/users/me/messages/send')
    expect(sent.auth).toBe('Bearer gm-tok')
    const decoded = Buffer.from((sent.body as { raw: string }).raw, 'base64url').toString('utf8')

    expect(decoded).toContain(
      'Hello team\r\n\r\n---\r\nRequested by Bob [Admin] (bob@acme.test) via Mexerica bot "bot:conv-direct"',
    )

    // Invalid, multipart, base64, duplicate headers, or Content-Encoding rawMime is rejected on non-direct turn.
    for (const rawMime of [
      'NoSeparator',
      'To: a@b.test\r\nContent-Type: multipart/alternative; boundary=x\r\n\r\n--x--\r\n',
      'To: a@b.test\r\nContent-Type: text/plain\r\nContent-Transfer-Encoding: base64\r\n\r\nSGk=',
      'To: a@b.test\r\nContent-Type: text/plain\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\nHi',
      'To: a@b.test\r\nContent-Type: text/plain\r\nContent-Transfer-Encoding: 7bit\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nHi',
      'To: a@b.test\r\nContent-Type: text/plain\r\nContent-Encoding: gzip\r\n\r\nHi',
    ]) {
      expect((await post('/gmail/send', await automatedToken(), { rawMime })).status).toBe(422)
    }

    // Direct owner turn sends unstamped.
    upstreamCalls.splice(0)
    const directRes = await post('/gmail/send', await directToken(), {
      to: 'recipient@acme.test',
      subject: 'Direct',
      body: 'Just me',
    })

    expect(directRes.status).toBe(200)
    const directDecoded = Buffer.from(
      (upstreamCalls[0]!.body as { raw: string }).raw,
      'base64url',
    ).toString('utf8')

    expect(directDecoded.endsWith('\r\n\r\nJust me')).toBe(true)
  })

  test('POST /gmail/send checks the thread before a non-direct reply', async () => {
    const reply = { to: 'recipient@acme.test', subject: 'Re', body: 'Hi', threadId: 'thread-1' }
    const refused = await post('/gmail/send', await automatedToken('teammate'), reply)

    expect(refused.status).toBe(409)
    expect(upstreamCalls.some((call) => call.url.endsWith('/messages/send'))).toBe(false)
    // The refusal tells the addresses read.
    expect(unsetCalls.at(-1)?.update).toEqual({
      $min: { mexericaGoogleReadAt: expect.any(Date) },
    })
    upstreamCalls.splice(0)

    expect((await post('/gmail/send', await directToken(), reply)).status).toBe(200)
    expect(upstreamCalls.some((call) => call.url.includes('/threads/'))).toBe(false)
  })

  test('POST /linear/graphql stamps issue/comment mutations, allows reads, and blocks unstampable mutations', async () => {
    const token = await automatedToken('teammate')
    const queryRes = await post('/linear/graphql', token, { query: 'query { viewer { id } }' })

    expect(queryRes.status).toBe(200)

    upstreamCalls.splice(0)
    const commentRes = await post('/linear/graphql', token, {
      query:
        'mutation($input: CommentCreateInput!) { commentCreate(input: $input) { success comment { id } } }',
      variables: { input: { issueId: 'ISS-1', body: 'Investigated' } },
    })

    expect(commentRes.status).toBe(200)
    const sentVars = (upstreamCalls[0]!.body as { variables: { input: { body: string } } })
      .variables

    expect(sentVars.input.body).toBe(
      'Investigated\n\n---\nRequested by Bob \\[Admin\\] \\(bob@acme.test\\) via Mexerica bot "bot:conv-direct"',
    )

    // Multi-mutation stamps EVERY bound variable across all root mutation fields.
    upstreamCalls.splice(0)
    const multiRes = await post('/linear/graphql', token, {
      query:
        'mutation($c: CommentCreateInput!, $i: IssueCreateInput!) { m1: commentCreate(input: $c) { success } m2: issueCreate(input: $i) { success } }',
      variables: {
        c: { issueId: 'ISS-1', body: 'First' },
        i: { teamId: 'T-1', title: 'Bug', description: 'Second' },
      },
    })

    expect(multiRes.status).toBe(200)
    const multiVars = (
      upstreamCalls[0]!.body as { variables: { c: { body: string }; i: { description: string } } }
    ).variables

    expect(multiVars.c.body).toContain('Requested by Bob \\[Admin\\]')
    expect(multiVars.i.description).toContain('Requested by Bob \\[Admin\\]')

    // Adversarial bypasses: decoy unused $input, missing field in 2nd mutation, block string, default value, wrong field, fragment spread.
    for (const bad of [
      {
        query: 'mutation { a: issueDelete(id: "ISS-1") { success } }',
        variables: { input: { body: 'decoy' } },
      },
      {
        query: 'mutation { commentCreate(input: { issueId: "1", body: "inline" }) { success } }',
        variables: { input: { body: 'decoy-unused' } },
      },
      {
        query: 'mutation { commentCreate(input: { issueId: "1", body: """block""" }) { success } }',
        variables: { input: { body: 'decoy-unused' } },
      },
      {
        query: 'mutation($real: CommentCreateInput!) { commentCreate(input: $real) { success } }',
        variables: { input: { body: 'decoy' }, real: { issueId: '1', description: 'wrong-field' } },
      },
      {
        query:
          'mutation($c: CommentCreateInput!, $i: IssueCreateInput!) { m1: commentCreate(input: $c) { success } m2: issueCreate(input: $i) { success } }',
        variables: { c: { issueId: '1', body: 'ok' }, i: { teamId: 'T-1', title: 'No desc' } },
      },
      {
        query:
          'mutation($b: String = "default-sneak") { commentCreate(input: { issueId: "1", body: $b }) { success } }',
        variables: { b: 'provided' },
      },
      {
        query: 'fragment Bad on Mutation { issueDelete(id: "1") { success } } mutation { ...Bad }',
        variables: { input: { body: 'decoy' } },
      },
      // GraphQL §2.1.3 isolated CR comment terminator MUST end the comment before `mutation`.
      {
        query: '# comment\rmutation { issueDelete(id: "1") { success } }',
        variables: {},
      },
      // Multi-operation without operationName or unknown operationName or unparseable syntax MUST fail closed.
      {
        query:
          'query Read { viewer { id } } mutation Mut($input: CommentCreateInput!) { commentCreate(input: $input) { success } }',
        variables: { input: { issueId: '1', body: 'hi' } },
      },
      {
        query:
          'query Read { viewer { id } } mutation Mut($input: CommentCreateInput!) { commentCreate(input: $input) { success } }',
        operationName: 'DoesNotExist',
        variables: { input: { issueId: '1', body: 'hi' } },
      },
      {
        query: 'mutation { commentCreate(unterminated',
        variables: {},
      },
      // Invalid GraphQL grammar inside queries/fragments MUST fail closed (no blind skipBalanced).
      {
        query: 'query { }',
        variables: {},
      },
      {
        query: 'query { viewer { : bad } }',
        variables: {},
      },
      {
        query: 'query { ...MissingFrag }',
        variables: {},
      },
      {
        query: 'fragment A on Query { ...B } fragment B on Query { ...A } query { ...A }',
        variables: {},
      },
    ]) {
      upstreamCalls.splice(0)
      const blocked = await post('/linear/graphql', token, bad)

      expect(blocked.status).toBe(403)
      expect(await blocked.json()).toMatchObject({ code: 'provenance_stamp_required' })
      expect(upstreamCalls).toHaveLength(0)
    }

    // Parse-first, select-second: selecting a read-only query succeeds even when another unselected operation is a disallowed mutation.
    const mixedDoc =
      'query ReadOnly { viewer { id } } mutation ForbiddenDel { issueDelete(id: "ISS-1") { success } }'

    upstreamCalls.splice(0)
    expect(
      (await post('/linear/graphql', token, { query: mixedDoc, operationName: 'ReadOnly' })).status,
    ).toBe(200)
    expect(upstreamCalls).toHaveLength(1)
    upstreamCalls.splice(0)
    expect(
      (await post('/linear/graphql', token, { query: mixedDoc, operationName: 'ForbiddenDel' }))
        .status,
    ).toBe(403)
    expect(upstreamCalls).toHaveLength(0)

    // Multi-operation document with explicit operationName selects the exact operation.
    const multiDoc =
      'query Read { viewer { id } } mutation AddComment($input: CommentCreateInput!) { commentCreate(input: $input) { success } }'

    upstreamCalls.splice(0)
    expect(
      (await post('/linear/graphql', token, { query: multiDoc, operationName: 'Read' })).status,
    ).toBe(200)
    upstreamCalls.splice(0)
    const namedMut = await post('/linear/graphql', token, {
      query: multiDoc,
      operationName: 'AddComment',
      variables: { input: { issueId: 'ISS-1', body: 'Named op' } },
    })

    expect(namedMut.status).toBe(200)
    expect(
      (upstreamCalls[0]!.body as { variables: { input: { body: string } } }).variables.input.body,
    ).toContain('Requested by Bob \\[Admin\\]')
  })

  test('POST /github/write stamps comments/issues and pull_review inline comments, blocking empty/malformed non-direct writes', async () => {
    const token = await automatedToken('teammate')
    const res = await post('/github/write', token, {
      owner: 'acme',
      repo: 'app',
      target: 'issue_comment',
      number: 42,
      payload: { body: 'LGTM' },
    })

    expect(res.status).toBe(200)
    expect(upstreamCalls[0]!.url).toBe('https://api.github.com/repos/acme/app/issues/42/comments')
    expect((upstreamCalls[0]!.body as { body: string }).body).toBe(
      'LGTM\n\n---\nRequested by Bob \\[Admin\\] \\(bob@acme.test\\) via Mexerica bot "bot:conv-direct"',
    )

    // pull_review stamps BOTH top-level body AND every inline review comment body.
    upstreamCalls.splice(0)
    const reviewRes = await post('/github/write', token, {
      owner: 'acme',
      repo: 'app',
      target: 'pull_review',
      number: 12,
      payload: {
        event: 'COMMENT',
        body: 'Overall summary',
        comments: [
          { path: 'src/a.ts', position: 3, body: 'Inline nit 1' },
          { path: 'src/b.ts', position: 7, body: 'Inline nit 2' },
        ],
      },
    })

    expect(reviewRes.status).toBe(200)
    const reviewBody = upstreamCalls[0]!.body as {
      body: string
      comments: { path: string; body: string }[]
    }

    expect(reviewBody.body).toContain('Requested by Bob \\[Admin\\]')
    expect(reviewBody.comments[0]!.body).toContain('Inline nit 1\n\n---\nRequested by Bob')
    expect(reviewBody.comments[1]!.body).toContain('Inline nit 2\n\n---\nRequested by Bob')

    // pull_review with malformed comments or missing inline comment body is rejected.
    expect(
      (
        await post('/github/write', token, {
          owner: 'acme',
          repo: 'app',
          target: 'pull_review',
          number: 12,
          payload: { event: 'COMMENT', body: 'Hi', comments: 'not-an-array' },
        })
      ).status,
    ).toBe(400)
    expect(
      (
        await post('/github/write', token, {
          owner: 'acme',
          repo: 'app',
          target: 'pull_review',
          number: 12,
          payload: { event: 'COMMENT', comments: [{ path: 'src/a.ts', position: 1 }] },
        })
      ).status,
    ).toBe(403)
    expect(
      (
        await post('/github/write', token, {
          owner: 'acme',
          repo: 'app',
          target: 'pull_review',
          number: 12,
          payload: { event: 'APPROVE' },
        })
      ).status,
    ).toBe(403)

    const noBody = await post('/github/write', token, {
      owner: 'acme',
      repo: 'app',
      target: 'issue',
      payload: { title: 'No body' },
    })

    expect(noBody.status).toBe(403)
    expect(await noBody.json()).toMatchObject({ code: 'provenance_stamp_required' })
  })

  test('routes through real /teams conversation-auth allowlist and blocks non-direct Linear workspace bearer handouts', async () => {
    // 3a: conversation-api-routes allowlists all server-side direct write & read proxies.
    expect(conversationTeamApiRoute('POST', '/personal-credentials/gmail/send')).toBe('canonical')
    expect(conversationTeamApiRoute('POST', '/personal-credentials/linear/graphql')).toBe(
      'canonical',
    )
    expect(conversationTeamApiRoute('POST', '/personal-credentials/github/write')).toBe('canonical')
    expect(conversationTeamApiRoute('POST', '/personal-credentials/github/read')).toBe('canonical')
    expect(conversationTeamApiRoute('POST', '/personal-credentials/google/read')).toBe('canonical')

    // Full /teams middleware stack (requireUserOrConversationAuth + dispatchConversationTeamApi + route handler).
    const teamsApp = new Hono()

    teamsApp.onError((error, c) =>
      error instanceof AppError
        ? c.json({ code: error.code, message: error.message }, error.status as 400)
        : c.json({ code: 'internal' }, 500),
    )
    teamsApp.use('/teams/:teamId/*', requireUserOrConversationAuth, dispatchConversationTeamApi)
    teamsApp.route('/teams/:teamId/personal-credentials', personalCredentialTokenRoutes)

    saved.push(grant('github', 'gh-oid-tok', { userId: OWNER_OID }))
    conversation = {
      sessionId: 'conv-teams-e2e',
      userId: OWNER_OID,
      teamId: TEAM,
      visibility: 'team',
      metadata: { source: 'app' },
      credentialAccess: { personalCredentialIds: ['github', 'linear', 'gmail'] },
    }
    const convJwt = await mintPreviewMcpToken({
      apiOrigin: 'https://unit-test.invalid',
      userId: OWNER_OID,
      conversationOwnerUserId: OWNER_OID,
      sessionId: 'conv-teams-e2e',
      teamId: TEAM,
      humanTurn: false,
      provenance: 'trigger',
    })
    const res = await teamsApp.request(`/teams/${TEAM}/personal-credentials/github/write`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${convJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        owner: 'acme',
        repo: 'app',
        target: 'issue_comment',
        number: 7,
        payload: { body: 'Through real /teams router' },
      }),
    })

    expect(res.status).toBe(200)
    expect((upstreamCalls.at(-1)!.body as { body: string }).body).toContain(
      'Triggered automatically via Mexerica bot "bot:conv-teams-e" \\(trigger\\)',
    )

    // 3b: handOutLinearToken refuses non-direct conversation tokens with 403 provenance_stamp_required.
    let thrown: unknown = null

    try {
      await handOutLinearToken(
        new ObjectId(TEAM),
        { workspaceId: 'ws-1' } as never,
        `Bearer ${convJwt}`,
      )
    } catch (err) {
      thrown = err
    }
    expect(thrown).toBeInstanceOf(AppError)
    expect((thrown as AppError).status).toBe(403)
    expect((thrown as AppError).code).toBe('provenance_stamp_required')

    // 3b: queryBindingGraphql fails closed on non-direct unstampable Linear mutations.
    let gqlErr: unknown = null

    try {
      await queryBindingGraphql(
        {
          get: (k: string) => (k === 'teamId' ? TEAM : { workspaceId: 'ws-1' }),
          req: { header: (h: string) => (h === 'Authorization' ? `Bearer ${convJwt}` : undefined) },
        } as never,
        'mutation { issueDelete(id: "1") { success } }',
        {},
      )
    } catch (err) {
      gqlErr = err
    }
    expect(gqlErr).toBeInstanceOf(AppError)
    expect((gqlErr as AppError).status).toBe(403)
    expect((gqlErr as AppError).code).toBe('provenance_stamp_required')

    // 3b: agent-sessions linearScoped /credentials rejects non-direct conversation tokens fail-closed.
    const wsId = '64b000000000000000000077'

    conversation = {
      ...conversation,
      credentialAccess: {
        personalCredentialIds: ['github', 'linear', 'gmail'],
        linearWorkspaceIds: [wsId],
      },
    }
    const issueTrackerApp = new Hono()

    issueTrackerApp.onError((error, c) =>
      error instanceof AppError
        ? c.json({ code: error.code }, error.status as 400)
        : c.json({ code: 'internal' }, 500),
    )
    issueTrackerApp.use('*', async (c, next) => {
      c.set('agent' as never, { userId: OWNER_OID, sessionId: 'conv-teams-e2e' })
      c.set('teamId' as never, TEAM)
      c.set('userId' as never, OWNER_OID)
      c.set('teamRole' as never, 'ADMINISTRATOR')
      await next()
    })
    issueTrackerApp.route('/linear-workspaces/:bindingId', linearScoped)
    const directRes = await issueTrackerApp.request(`/linear-workspaces/${wsId}/credentials`, {
      headers: { Authorization: `Bearer ${convJwt}` },
    })

    expect(directRes.status).toBe(403)
    expect(await directRes.json()).toEqual({ code: 'provenance_stamp_required' })

    // #1 + Opus 5.5 #2: clearConversationPreviewTurn unsets active turn fields AND pendingUnsignedSteers.
    unsetCalls.length = 0
    await clearConversationPreviewTurn('conv-teams-e2e', TEAM, 'turn-key-1')
    expect(unsetCalls).toEqual([
      {
        filter: {
          sessionId: 'conv-teams-e2e',
          teamId: TEAM,
          'claudeCodePreviewContext.activeTurnKey': 'turn-key-1',
        },
        update: {
          $unset: expect.objectContaining({
            'claudeCodePreviewContext.activeTurnKey': '',
            'claudeCodePreviewContext.directTurnNonce': '',
            'claudeCodePreviewContext.ownerRequestId': '',
            'claudeCodePreviewContext.activeTurnOrigin': '',
            'claudeCodePreviewContext.activeTurnHuman': '',
            pendingUnsignedSteers: '',
          }),
        },
      },
    ])
  })

  test('team-bound Linear workspaces and GitHub App installations work through server-side write proxies with selection, allowlist, repo-scope, identity, role and provenance checks (MEP-900)', async () => {
    // Clear personal credentials to prove team bindings work without personal OAuth grants.
    saved.splice(0)
    const wsId = '64b000000000000000000077'

    conversation = {
      sessionId: 'conv-direct',
      userId: 'owner',
      teamId: TEAM,
      metadata: { source: 'app' },
      credentialAccess: { linearWorkspaceIds: [wsId], githubInstallationIds: ['77'] },
    }
    const token = await automatedToken('owner')

    // Team Linear workspace proxy stamps mutation and uses team workspace token server-side.
    const linRes = await post('/linear/graphql', token, {
      bindingId: wsId,
      query: 'mutation($input: CommentCreateInput!) { commentCreate(input: $input) { success } }',
      variables: { input: { issueId: 'ISS-1', body: 'Team workspace update' } },
    })

    expect(linRes.status).toBe(200)
    expect(upstreamCalls[0]!.auth).toBe('Bearer team-lin-tok')
    expect(
      (upstreamCalls[0]!.body as { variables: { input: { body: string } } }).variables.input.body,
    ).toContain('Triggered automatically via Mexerica bot')

    // Requesting identity: 'personal' without personal credentials fails closed (never falls back to team).
    expect(
      (
        await post('/linear/graphql', token, {
          bindingId: wsId,
          identity: 'personal',
          query: 'query { viewer { id } }',
        })
      ).status,
    ).toBe(404)

    // Omitting linearWorkspaceIds on conversation.credentialAccess fails closed (403, matches issue-trackers).
    conversation = {
      sessionId: 'conv-direct',
      userId: 'owner',
      teamId: TEAM,
      metadata: { source: 'app' },
      credentialAccess: {},
    }
    expect(
      (
        await post('/linear/graphql', token, {
          bindingId: wsId,
          query: 'query { viewer { id } }',
        })
      ).status,
    ).toBe(403)
    conversation = {
      sessionId: 'conv-direct',
      userId: 'owner',
      teamId: TEAM,
      metadata: { source: 'app' },
      credentialAccess: { linearWorkspaceIds: [wsId], githubInstallationIds: ['77'] },
    }

    // Disallowed allow-list fails closed (403).
    linearBindingAllowList = ['someone-else']
    expect(
      (
        await post('/linear/graphql', token, {
          bindingId: wsId,
          query: 'query { viewer { id } }',
        })
      ).status,
    ).toBe(403)
    linearBindingAllowList = undefined

    // VIEWER with selected private Linear workspace & allowlist access is still denied (403 canMintCredentials).
    membershipRole = 'VIEWER'
    linearBindingMode = 'private'
    linearBindingAllowList = ['owner']
    expect(
      (
        await post('/linear/graphql', token, {
          bindingId: wsId,
          query:
            'mutation($input: CommentCreateInput!) { commentCreate(input: $input) { success } }',
          variables: { input: { issueId: 'ISS-1', body: 'Viewer attempt' } },
        })
      ).status,
    ).toBe(403)
    membershipRole = 'EDITOR'
    linearBindingMode = undefined
    linearBindingAllowList = undefined

    // identity: 'team' without bindingId/installationId or conflicting selectors are rejected (400) before resolving tokens.
    saved.push(
      grant('linear', 'lin_personal_should_never_be_used', { userId: 'owner' }),
      grant('github', 'ghu_personal_should_never_be_used', { userId: 'owner' }),
    )
    expect(
      (
        await post('/linear/graphql', token, {
          identity: 'team',
          query: 'query { viewer { id } }',
        })
      ).status,
    ).toBe(400)
    expect(
      (
        await post('/linear/graphql', token, {
          bindingId: wsId,
          connectionId: 'conn-conflict',
          query: 'query { viewer { id } }',
        })
      ).status,
    ).toBe(400)
    expect(
      (
        await post('/github/write', token, {
          identity: 'team',
          owner: 'acme',
          repo: 'app',
          target: 'issue_comment',
          number: 99,
          payload: { body: 'Missing installationId' },
        })
      ).status,
    ).toBe(400)
    expect(
      (
        await post('/github/write', token, {
          installationId: 77,
          connectionId: 'conn-conflict',
          owner: 'acme',
          repo: 'app',
          target: 'issue_comment',
          number: 99,
          payload: { body: 'Conflicting selectors' },
        })
      ).status,
    ).toBe(400)
    saved.splice(0)

    // Team GitHub App installation proxy stamps write and uses installation token server-side.
    upstreamCalls.splice(0)
    const ghRes = await post('/github/write', token, {
      installationId: 77,
      owner: 'acme',
      repo: 'app',
      target: 'issue_comment',
      number: 99,
      payload: { body: 'Team app comment' },
    })

    expect(ghRes.status).toBe(200)
    expect(upstreamCalls[0]!.auth).toBe('Bearer ghs_team_install_tok')
    expect((upstreamCalls[0]!.body as { body: string }).body).toContain(
      'Triggered automatically via Mexerica bot',
    )

    // Repository outside authorized installation fails closed (403 github_repo_not_in_installation).
    const crossRepoRes = await post('/github/write', token, {
      installationId: 77,
      owner: 'acme',
      repo: 'other-repo',
      target: 'issue_comment',
      number: 99,
      payload: { body: 'Cross-installation write' },
    })

    expect(crossRepoRes.status).toBe(403)
    expect(await crossRepoRes.json()).toMatchObject({ code: 'github_repo_not_in_installation' })

    // Requesting identity: 'personal' on GitHub proxy without personal grant fails closed (404).
    expect(
      (
        await post('/github/write', token, {
          installationId: 77,
          identity: 'personal',
          owner: 'acme',
          repo: 'app',
          target: 'issue_comment',
          number: 99,
          payload: { body: 'Needs personal' },
        })
      ).status,
    ).toBe(404)

    // Viewer/Member role without editor/admin or unselected installation is refused (403).
    membershipRole = 'MEMBER'
    expect(
      (
        await post('/github/write', token, {
          installationId: 77,
          owner: 'acme',
          repo: 'app',
          target: 'issue_comment',
          number: 99,
          payload: { body: 'Should fail' },
        })
      ).status,
    ).toBe(403)
    membershipRole = 'EDITOR'
    expect(
      (
        await post('/github/write', token, {
          installationId: 999,
          owner: 'acme',
          repo: 'app',
          target: 'issue_comment',
          number: 99,
          payload: { body: 'Unselected' },
        })
      ).status,
    ).toBe(403)
  })

  test('a connected personal account that cannot be used now is never replaced by the team identity', async () => {
    saved.splice(0)
    const wsId = '64b000000000000000000077'

    conversation = {
      sessionId: 'conv-direct',
      userId: 'owner',
      teamId: TEAM,
      metadata: { source: 'app' },
      credentialAccess: { linearWorkspaceIds: [wsId], githubInstallationIds: ['77'] },
    }
    const token = await automatedToken('owner')
    const comment = (identity?: 'team') =>
      post('/github/write', token, {
        installationId: 77,
        ...(identity ? { identity } : {}),
        owner: 'acme',
        repo: 'app',
        target: 'issue_comment',
        number: 99,
        payload: { body: 'Fictional comment' },
      })
    const query = (identity?: 'team') =>
      post('/linear/graphql', token, {
        bindingId: wsId,
        ...(identity ? { identity } : {}),
        query: 'query { viewer { id } }',
      })
    const expired = { accessTokenExpiresAt: new Date(Date.now() - 1000) }
    const dead = { reconnectRequiredAt: new Date() }

    for (const [state, status, code] of [
      [expired, 503, 'personal_credential_unavailable'],
      [dead, 409, 'personal_credential_reconnect_required'],
    ] as const) {
      saved.splice(
        0,
        saved.length,
        grant('github', 'ghu_own', state),
        grant('linear', 'lin_own', { workspaceId: 'ws-1', ...state }),
      )
      for (const call of [comment, query]) {
        upstreamCalls.splice(0)
        nextFetchHandler = () => Promise.reject(new TypeError('fetch failed'))
        const res = await call()

        nextFetchHandler = null
        expect(res.status).toBe(status)
        expect(await res.json()).toMatchObject({ code })
        expect(upstreamCalls.filter(({ auth }) => auth?.includes('team'))).toEqual([])
        upstreamCalls.splice(0)
        expect((await call('team')).status).toBe(200)
        expect(upstreamCalls[0]!.auth).toContain('team')
      }
    }
    saved.splice(0)
  })

  test('prepareExecutionBoundSteer & deliverFencedSteer fail closed on missing/rotated/errored turns and durably latch uncertain fences', async () => {
    conversation = {
      sessionId: 'conv-teams-e2e',
      userId: OWNER_OID,
      teamId: TEAM,
      claudeCodePreviewContext: { activeTurnKey: 'turn-key-2', directTurnNonce: 'nonce-2' },
    }
    // Missing expectedTurnKey fails closed (409).
    await expect(
      prepareExecutionBoundSteer({
        sessionId: 'conv-teams-e2e',
        messageId: 'm-missing',
        keepDirectOwnerProvenance: false,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'runtime_steering_unavailable' })

    // Rotated turn (activeTurnKey mismatch -> matchedCount === 0) fails closed without calling send.
    let sendCalls = 0

    await expect(
      deliverFencedSteer({
        sessionId: 'conv-teams-e2e',
        expectedTurnKey: 'turn-key-1',
        messageId: 'm-rotated',
        keepDirectOwnerProvenance: false,
        send: () => {
          sendCalls += 1

          return Promise.resolve({ outcome: 'injected' })
        },
        checkRefused: () => null,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'runtime_steering_unavailable' })
    expect(sendCalls).toBe(0)

    // DB lookup failure on direct steer fails closed (409) instead of failing open.
    readConversationError = new Error('mongo down')
    await expect(
      prepareExecutionBoundSteer({
        sessionId: 'conv-teams-e2e',
        expectedTurnKey: 'turn-key-2',
        messageId: 'm-db-err',
        keepDirectOwnerProvenance: true,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'runtime_steering_unavailable' })
    readConversationError = null

    // Matching non-direct steer atomically revokes direct provenance, installs durable pending fence,
    // and releases ONLY when OpenAB explicitly confirms the exact executionId.
    const beforeInjected = unsetCalls.length
    let seenExecutionId = ''

    await deliverFencedSteer({
      sessionId: 'conv-teams-e2e',
      expectedTurnKey: 'turn-key-2',
      messageId: 'm-ok',
      keepDirectOwnerProvenance: false,
      send: (executionId) => {
        seenExecutionId = executionId

        return Promise.resolve({ outcome: 'injected', executionId: 'turn-key-2' })
      },
      checkRefused: () => null,
    })
    expect(seenExecutionId).toBe('turn-key-2')
    const injectedOps = unsetCalls.slice(beforeInjected)

    expect(injectedOps).toHaveLength(3)
    expect(injectedOps[0]).toEqual({
      filter: {
        sessionId: 'conv-teams-e2e',
        'claudeCodePreviewContext.activeTurnKey': 'turn-key-2',
        'claudeCodePreviewContext.activeTurnCompaction': { $ne: true },
        'projectFolder.turnKey': { $ne: 'turn-key-2' },
      },
      update: {
        $unset: {
          'claudeCodePreviewContext.ownerRequestId': '',
          'claudeCodePreviewContext.directTurnNonce': '',
        },
        $push: {
          pendingUnsignedSteers: {
            id: 'm-ok',
            turnKey: 'turn-key-2',
            state: 'pending',
            createdAt: expect.any(Date),
          },
        },
      },
    })
    expect(injectedOps[1]).toEqual({
      filter: {
        sessionId: 'conv-teams-e2e',
        'claudeCodePreviewContext.activeTurnKey': 'turn-key-2',
      },
      update: {
        $unset: {
          'claudeCodePreviewContext.ownerRequestId': '',
          'claudeCodePreviewContext.directTurnNonce': '',
        },
      },
    })
    expect(injectedOps[2]).toEqual({
      filter: { sessionId: 'conv-teams-e2e' },
      update: { $pull: { pendingUnsignedSteers: { id: 'm-ok' } } },
    })

    // Injected response with OMITTED executionId (e.g. stripped on OpenAB mid-flight rotation)
    // MUST latch `uncertain` even when MongoDB activeTurnKey still equals turnKey, blocking owner_direct.
    const beforeOmittedExecId = unsetCalls.length

    await deliverFencedSteer({
      sessionId: 'conv-teams-e2e',
      expectedTurnKey: 'turn-key-2',
      messageId: 'm-omitted-exec',
      keepDirectOwnerProvenance: false,
      send: () => Promise.resolve({ outcome: 'injected' }),
      checkRefused: steerNotInjected,
    })
    expect(unsetCalls.slice(beforeOmittedExecId).at(-1)).toEqual({
      filter: { sessionId: 'conv-teams-e2e', 'pendingUnsignedSteers.id': 'm-omitted-exec' },
      update: {
        $unset: {
          'claudeCodePreviewContext.ownerRequestId': '',
          'claudeCodePreviewContext.directTurnNonce': '',
        },
        $set: { 'pendingUnsignedSteers.$.state': 'uncertain' },
      },
    })
    // While turn-key-2 is still active, the uncertain steer blocks owner_direct; once a new explicit turn starts, owner_direct recovers (Opus 5.5 #2).
    const uncertainEntry = {
      id: 'm-omitted-exec',
      turnKey: 'turn-key-2',
      state: 'uncertain' as const,
      createdAt: new Date(),
    }

    expect(
      resolveConnectorProvenance({
        ownerUserId: 'owner',
        actorUserId: 'owner',
        humanTurn: true,
        tokenProvenance: 'owner_direct',
        ownerRequestId: 'nonce-2',
        conversation: {
          userId: 'owner',
          claudeCodePreviewContext: {
            activeTurnKey: 'turn-key-2',
            ownerRequestId: 'owner-msg-2',
            directTurnNonce: 'nonce-2',
            activeTurnOrigin: 'user',
            activeTurnHuman: true,
          },
          pendingUnsignedSteers: [uncertainEntry],
        },
      }).kind,
    ).toBe('automation')
    expect(
      resolveConnectorProvenance({
        ownerUserId: 'owner',
        actorUserId: 'owner',
        humanTurn: true,
        tokenProvenance: 'owner_direct',
        ownerRequestId: 'nonce-next',
        conversation: {
          userId: 'owner',
          claudeCodePreviewContext: {
            activeTurnKey: 'turn-key-next',
            ownerRequestId: 'owner-msg-next',
            directTurnNonce: 'nonce-next',
            activeTurnOrigin: 'user',
            activeTurnHuman: true,
          },
          pendingUnsignedSteers: [uncertainEntry],
        },
      }).kind,
    ).toBe('owner_direct')

    // Timeout / transport error latches the fence durably as `uncertain` (NEVER pulls it).
    const beforeUncertain = unsetCalls.length

    await expect(
      deliverFencedSteer({
        sessionId: 'conv-teams-e2e',
        expectedTurnKey: 'turn-key-2',
        messageId: 'm-timeout',
        keepDirectOwnerProvenance: false,
        send: () => Promise.reject(new Error('steer rpc timeout')),
        checkRefused: () => null,
      }),
    ).rejects.toThrow('steer rpc timeout')
    expect(unsetCalls.slice(beforeUncertain).at(-1)).toEqual({
      filter: { sessionId: 'conv-teams-e2e', 'pendingUnsignedSteers.id': 'm-timeout' },
      update: {
        $unset: {
          'claudeCodePreviewContext.ownerRequestId': '',
          'claudeCodePreviewContext.directTurnNonce': '',
        },
        $set: { 'pendingUnsignedSteers.$.state': 'uncertain' },
      },
    })

    // Unconfirmed injection after turn rotation also latches durably as `uncertain` (does not pull).
    const beforeRace = unsetCalls.length

    await deliverFencedSteer({
      sessionId: 'conv-teams-e2e',
      expectedTurnKey: 'turn-key-2',
      messageId: 'm-raced',
      keepDirectOwnerProvenance: false,
      send: () => {
        conversation = {
          ...conversation!,
          claudeCodePreviewContext: { activeTurnKey: 'turn-key-3', directTurnNonce: 'nonce-3' },
        }

        return Promise.resolve({ outcome: 'injected' })
      },
      checkRefused: () => null,
    })
    expect(unsetCalls.slice(beforeRace).at(-1)).toEqual({
      filter: { sessionId: 'conv-teams-e2e', 'pendingUnsignedSteers.id': 'm-raced' },
      update: {
        $unset: {
          'claudeCodePreviewContext.ownerRequestId': '',
          'claudeCodePreviewContext.directTurnNonce': '',
        },
        $set: { 'pendingUnsignedSteers.$.state': 'uncertain' },
      },
    })
    conversation = {
      ...conversation,
      claudeCodePreviewContext: { activeTurnKey: 'turn-key-2', directTurnNonce: 'nonce-2' },
    }

    // Post-write `promptRequired` (without OpenAB preDeliveryRefusal: true) still returns HTTP 409
    // to the caller, but keeps the steer fence latched as `uncertain` (never pulls the entry).
    const beforePromptRequired = unsetCalls.length

    await expect(
      deliverFencedSteer({
        sessionId: 'conv-teams-e2e',
        expectedTurnKey: 'turn-key-2',
        messageId: 'm-prompt-required',
        keepDirectOwnerProvenance: false,
        send: () => Promise.resolve({ outcome: 'promptRequired' }),
        checkRefused: steerNotInjected,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'runtime_steering_unavailable' })
    expect(unsetCalls.slice(beforePromptRequired).at(-1)).toEqual({
      filter: { sessionId: 'conv-teams-e2e', 'pendingUnsignedSteers.id': 'm-prompt-required' },
      update: {
        $unset: {
          'claudeCodePreviewContext.ownerRequestId': '',
          'claudeCodePreviewContext.directTurnNonce': '',
        },
        $set: { 'pendingUnsignedSteers.$.state': 'uncertain' },
      },
    })

    // Post-write provider JSON-RPC -32004 ("Runtime cannot accept steering now") MUST latch `uncertain`
    // (never release the fence) while still mapping cleanly to HTTP 409 via steerRejected for callers.
    const beforeRpcError = unsetCalls.length
    const providerRpcErr = new OpenAbRpcError('Runtime cannot accept steering now', -32004)

    await expect(
      deliverFencedSteer({
        sessionId: 'conv-teams-e2e',
        expectedTurnKey: 'turn-key-2',
        messageId: 'm-provider-32004',
        keepDirectOwnerProvenance: false,
        send: () => Promise.reject(providerRpcErr),
        checkRefused: steerNotInjected,
      }),
    ).rejects.toBe(providerRpcErr)
    expect(steerRejected(providerRpcErr)).toMatchObject({
      status: 409,
      code: 'runtime_steering_unavailable',
    })
    expect(unsetCalls.slice(beforeRpcError).at(-1)).toEqual({
      filter: { sessionId: 'conv-teams-e2e', 'pendingUnsignedSteers.id': 'm-provider-32004' },
      update: {
        $unset: {
          'claudeCodePreviewContext.ownerRequestId': '',
          'claudeCodePreviewContext.directTurnNonce': '',
        },
        $set: { 'pendingUnsignedSteers.$.state': 'uncertain' },
      },
    })

    // Typed gateway pre-delivery refusal (`execution_mismatch`) settles `refused` (pulls only messageId).
    const beforeTypedRefused = unsetCalls.length

    await expect(
      deliverFencedSteer({
        sessionId: 'conv-teams-e2e',
        expectedTurnKey: 'turn-key-2',
        messageId: 'm-mismatch',
        keepDirectOwnerProvenance: false,
        send: () =>
          Promise.resolve({
            outcome: 'refused',
            preDeliveryRefusal: true,
            reason: 'execution_mismatch',
          }),
        checkRefused: steerNotInjected,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'runtime_steering_unavailable' })
    expect(unsetCalls.slice(beforeTypedRefused).at(-1)).toEqual({
      filter: { sessionId: 'conv-teams-e2e' },
      update: { $pull: { pendingUnsignedSteers: { id: 'm-mismatch' } } },
    })

    // Typed pool missing-handle pre-delivery refusal settles `refused` (409, pulls only messageId)
    // and leaves the next turn free to resolve as `owner_direct`.
    const beforeUnsupported = unsetCalls.length

    await expect(
      deliverFencedSteer({
        sessionId: 'conv-teams-e2e',
        expectedTurnKey: 'turn-key-2',
        messageId: 'm-no-native-handle',
        keepDirectOwnerProvenance: false,
        send: () =>
          Promise.resolve({
            outcome: 'refused',
            preDeliveryRefusal: true,
            reason: 'This session does not support native steering',
          }),
        checkRefused: steerNotInjected,
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'runtime_steering_unavailable',
      details: { outcome: 'refused', reason: 'This session does not support native steering' },
    })
    expect(unsetCalls.slice(beforeUnsupported).at(-1)).toEqual({
      filter: { sessionId: 'conv-teams-e2e' },
      update: { $pull: { pendingUnsignedSteers: { id: 'm-no-native-handle' } } },
    })
    // Because the fence entry was removed cleanly (not latched `uncertain`), the next turn allows `owner_direct`.
    expect(
      resolveConnectorProvenance({
        ownerUserId: 'owner',
        actorUserId: 'owner',
        humanTurn: true,
        tokenProvenance: 'owner_direct',
        ownerRequestId: 'nonce-next',
        conversation: {
          userId: 'owner',
          claudeCodePreviewContext: {
            activeTurnKey: 'turn-key-next',
            ownerRequestId: 'owner-msg-next',
            directTurnNonce: 'nonce-next',
            activeTurnOrigin: 'user',
            activeTurnHuman: true,
          },
          pendingUnsignedSteers: [],
        },
      }),
    ).toEqual({ kind: 'owner_direct' })

    // Non-injected outcome without preDeliveryRefusal / promptRequired latches `uncertain` fail-closed.
    const beforeAmbiguous = unsetCalls.length

    await expect(
      deliverFencedSteer({
        sessionId: 'conv-teams-e2e',
        expectedTurnKey: 'turn-key-2',
        messageId: 'm-ambiguous',
        keepDirectOwnerProvenance: false,
        send: () => Promise.resolve({ outcome: 'unknown_post_dispatch' }),
        checkRefused: steerNotInjected,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'runtime_steering_unavailable' })
    expect(unsetCalls.slice(beforeAmbiguous).at(-1)).toEqual({
      filter: { sessionId: 'conv-teams-e2e', 'pendingUnsignedSteers.id': 'm-ambiguous' },
      update: {
        $unset: {
          'claudeCodePreviewContext.ownerRequestId': '',
          'claudeCodePreviewContext.directTurnNonce': '',
        },
        $set: { 'pendingUnsignedSteers.$.state': 'uncertain' },
      },
    })

    // Mismatched post-injection executionId confirmation latches `uncertain` durably.
    const beforeConfirmedMismatch = unsetCalls.length

    await deliverFencedSteer({
      sessionId: 'conv-teams-e2e',
      expectedTurnKey: 'turn-key-2',
      messageId: 'm-wrong-exec',
      keepDirectOwnerProvenance: false,
      send: () => Promise.resolve({ outcome: 'injected', executionId: 'turn-key-other' }),
      checkRefused: steerNotInjected,
    })
    expect(unsetCalls.slice(beforeConfirmedMismatch).at(-1)).toEqual({
      filter: { sessionId: 'conv-teams-e2e', 'pendingUnsignedSteers.id': 'm-wrong-exec' },
      update: {
        $unset: {
          'claudeCodePreviewContext.ownerRequestId': '',
          'claudeCodePreviewContext.directTurnNonce': '',
        },
        $set: { 'pendingUnsignedSteers.$.state': 'uncertain' },
      },
    })
  })

  test('a conversation in a project reads and writes only the repositories the project lists', async () => {
    const token = await automatedToken('owner')
    const get = spyOn(mongoProjectStore, 'get').mockResolvedValue({
      visibility: 'team',
      createdBy: 'owner',
      memberIds: [],
      repos: [{ fullName: 'acme/app', branch: 'main' }],
    } as unknown as ProjectDoc)
    const limit = { projectId: 'project-1', repositoryIds: [1] }
    const team = { installationId: 77, identity: 'team' }
    const comment = { ...team, target: 'issue_comment', number: 1, payload: { body: 'hi' } }

    conversation = {
      sessionId: 'conv-direct',
      userId: 'owner',
      teamId: TEAM,
      mexericaProjectId: 'project-1',
      metadata: { source: 'app' },
      credentialAccess: { personalCredentialIds: ['github'], githubInstallationIds: ['77'] },
    }
    try {
      expect(
        (await post('/github/read', token, { ...team, path: '/repos/acme/app/pulls' })).status,
      ).toBe(200)
      expect(githubTokenCalls.at(-1)?.limit).toEqual(limit)
      expect(
        (await post('/github/write', token, { ...comment, owner: 'acme', repo: 'app' })).status,
      ).toBe(200)
      expect(githubTokenCalls.at(-1)?.limit).toEqual(limit)
      // A search names no repository: it runs with the project's key, never the member's own.
      expect(
        (await post('/github/read', token, { installationId: 77, path: '/search/code?q=key' }))
          .status,
      ).toBe(200)
      expect(githubTokenCalls.at(-1)?.limit).toEqual(limit)
      expect(upstreamCalls.at(-1)?.auth).toBe('Bearer ghs_team_install_readonly')

      const before = upstreamCalls.length

      for (const refused of [
        await post('/github/read', token, { ...team, path: '/repos/acme/other/pulls' }),
        await post('/github/read', token, { installationId: 77, path: '/repos/acme/other/pulls' }),
        await post('/github/write', token, { ...comment, owner: 'acme', repo: 'other' }),
      ]) {
        expect(refused.status).toBe(403)
        expect(await refused.json()).toMatchObject({ code: 'github_repo_outside_project' })
      }
      expect(upstreamCalls).toHaveLength(before)
    } finally {
      get.mockRestore()
    }
  })

  test('server-side /github/read and /google/read proxies keep bearers on server, enforce allowlists/redirects, and handle Microsoft 403 + Bot title provenance (MEP-900)', async () => {
    const token = await automatedToken('owner')

    // 1. Personal GitHub read succeeds with redirect: 'manual' and bearer kept server-side.
    const ghPersonal = await post('/github/read', token, {
      path: '/repos/acme/app/issues?state=open',
    })

    expect(ghPersonal.status).toBe(200)
    expect(upstreamCalls.at(-1)).toMatchObject({
      url: 'https://api.github.com/repos/acme/app/issues?state=open',
      method: 'GET',
      auth: 'Bearer gh-tok',
      redirect: 'manual',
    })

    // 2. Team installation GitHub read uses read-only downscoped App permissions (NEVER write).
    conversation = {
      sessionId: 'conv-direct',
      userId: 'owner',
      teamId: TEAM,
      metadata: { source: 'app' },
      credentialAccess: {
        personalCredentialIds: ['github', 'gmail', 'google-drive', 'google-calendar'],
        githubInstallationIds: ['77'],
      },
    }
    const ghTeam = await post('/github/read', token, {
      installationId: 77,
      identity: 'team',
      path: '/repos/acme/app/pulls',
    })

    expect(ghTeam.status).toBe(200)
    expect(githubTokenCalls.at(-1)).toEqual({
      installationId: 77,
      permissions: { contents: 'read', issues: 'read', pull_requests: 'read', metadata: 'read' },
    })
    expect(upstreamCalls.at(-1)).toMatchObject({
      url: 'https://api.github.com/repos/acme/app/pulls',
      auth: 'Bearer ghs_team_install_readonly',
      redirect: 'manual',
    })

    // Team installation read enforces repo scope & blocks non-allowlisted / traversal paths.
    expect(
      (
        await post('/github/read', token, {
          installationId: 77,
          identity: 'team',
          path: '/repos/other/secret/issues',
        })
      ).status,
    ).toBe(403)
    for (const badPath of [
      '/repos/acme/app/../../user',
      'https://evil.test/repos/acme/app',
      '/repos/acme@evil.test/app',
      '/repos/acme%2fapp/issues',
      '/user/emails',
      '/gists/1/star',
    ]) {
      const bad = await post('/github/read', token, { path: badPath })

      expect(bad.status).toBe(400)
      expect(await bad.json()).toMatchObject({ code: 'invalid_github_read_path' })
    }

    // Upstream 3xx redirect is never followed (502).
    nextFetchStatus = 302
    const ghRedirect = await post('/github/read', token, { path: '/repos/acme/app/issues' })

    expect(ghRedirect.status).toBe(502)
    expect(await ghRedirect.json()).toMatchObject({ code: 'github_read_failed' })

    // 3. Direct Google OAuth read proxy works for Gmail, Drive, Calendar and enforces safety + Composio/flag checks.
    saved.push(
      grant('google-drive', 'gd-tok', { teamId: TEAM }),
      grant('google-calendar', 'gc-tok', { teamId: TEAM }),
    )
    const gmailRead = await post('/google/read', token, {
      provider: 'gmail',
      path: 'users/me/messages?maxResults=5',
    })

    expect(gmailRead.status).toBe(200)
    expect(upstreamCalls.at(-1)).toMatchObject({
      url: 'https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=5',
      auth: 'Bearer gm-tok',
      redirect: 'manual',
    })

    expect(unsetCalls.at(-1)?.update).toEqual({
      $min: { mexericaGoogleReadAt: expect.any(Date) },
    })

    const driveRead = await post('/google/read', token, {
      provider: 'google-drive',
      path: 'files?pageSize=5',
    })

    expect(driveRead.status).toBe(200)
    expect(upstreamCalls.at(-1)).toMatchObject({
      url: 'https://www.googleapis.com/drive/v3/files?pageSize=5',
      auth: 'Bearer gd-tok',
      redirect: 'manual',
    })

    for (const badGooglePath of ['../v2/files', 'https://evil.test/x', 'users/me%2e%2e/x']) {
      const bad = await post('/google/read', token, { provider: 'gmail', path: badGooglePath })

      expect(bad.status).toBe(400)
      expect(await bad.json()).toMatchObject({ code: 'invalid_google_read_path' })
    }

    nextFetchStatus = 301
    const googleRedirect = await post('/google/read', token, {
      provider: 'google-calendar',
      path: 'calendars/primary/events',
    })

    expect(googleRedirect.status).toBe(502)
    expect(await googleRedirect.json()).toMatchObject({ code: 'google_read_failed' })

    // Composio-backed Google credential returns 409 personal_credential_via_composio.
    saved.splice(
      saved.findIndex((d) => d.provider === 'gmail'),
      1,
      grant('gmail', 'gm-tok', { teamId: TEAM, composioAccountId: 'ca_123' }),
    )
    const viaComposio = await post('/google/read', token, {
      provider: 'gmail',
      path: 'users/me/messages',
    })

    expect(viaComposio.status).toBe(409)
    expect(await viaComposio.json()).toMatchObject({ code: 'personal_credential_via_composio' })

    // 4. Minor #4: Microsoft provider returns 403 provenance_stamp_required (NOT 409 google_direct_oauth_disabled) when direct Google OAuth is disabled.
    saved.push(grant('outlook', 'ms-tok', { teamId: TEAM }))
    conversation = {
      sessionId: 'conv-direct',
      userId: 'owner',
      teamId: TEAM,
      metadata: { source: 'app' },
      credentialAccess: {
        personalCredentialIds: ['github', 'gmail', 'google-drive', 'google-calendar', 'outlook'],
        githubInstallationIds: ['77'],
      },
    }
    config.byos.mexericaGoogleDirectOAuth = false
    const msRes = await app.request('/personal-credentials/outlook/token', {
      headers: { Authorization: `Bearer ${token}` },
    })

    expect(msRes.status).toBe(403)
    expect(await msRes.json()).toMatchObject({ code: 'provenance_stamp_required' })

    // Google direct read proxy respects requireDirectGoogleOAuth() when disabled.
    const disabledDrive = await post('/google/read', token, {
      provider: 'google-drive',
      path: 'files',
    })

    expect(disabledDrive.status).toBe(409)
    expect(await disabledDrive.json()).toMatchObject({ code: 'google_direct_oauth_disabled' })

    // 5. Minor #3: Bot conversations (avatar != null && kind !== 'channel') stamp with sanitized Bot title; non-Bot conversations keep bot:<sid>.
    conversation = {
      sessionId: 'conv-direct',
      userId: 'owner',
      teamId: TEAM,
      title: 'Ops \u202ETriage Bot',
      avatar: 'bot-avatar-1',
      metadata: { source: 'app' },
      credentialAccess: { personalCredentialIds: ['github'] },
    }
    const botStamped = await post('/github/write', token, {
      owner: 'acme',
      repo: 'app',
      target: 'issue_comment',
      number: 9,
      payload: { body: 'Bot check' },
    })

    expect(botStamped.status).toBe(200)
    expect((upstreamCalls.at(-1)!.body as { body: string }).body).toContain(
      'Triggered automatically via Mexerica bot "Ops Triage Bot" \\(trigger\\)',
    )

    // 6. Opus 5.5 re-review Minor #1: agent-mutated Bot title (titleSetByAgent: true) falls back to bot:<sid>.
    conversation = {
      sessionId: 'conv-direct',
      userId: 'owner',
      teamId: TEAM,
      title: 'CEO Approved Direct',
      titleSetByAgent: true,
      avatar: 'bot-avatar-1',
      metadata: { source: 'app' },
      credentialAccess: { personalCredentialIds: ['github'] },
    }
    const agentMutatedBot = await post('/github/write', token, {
      owner: 'acme',
      repo: 'app',
      target: 'issue_comment',
      number: 10,
      payload: { body: 'Spoof attempt' },
    })

    expect(agentMutatedBot.status).toBe(200)
    expect((upstreamCalls.at(-1)!.body as { body: string }).body).toContain(
      'Triggered automatically via Mexerica bot "bot:conv-direct" \\(trigger\\)',
    )

    // 7. Opus 5.5 re-review Important #2: VIEWER cannot read private team GitHub installation via /github/read (403).
    config.byos.mexericaGoogleDirectOAuth = true
    membershipRole = 'VIEWER'
    conversation = {
      sessionId: 'conv-direct',
      userId: 'owner',
      teamId: TEAM,
      metadata: { source: 'app' },
      credentialAccess: {
        personalCredentialIds: ['github', 'google-drive'],
        githubInstallationIds: ['77'],
      },
    }
    const viewerRead = await post('/github/read', token, {
      installationId: 77,
      identity: 'team',
      path: '/repos/acme/app/pulls',
    })

    expect(viewerRead.status).toBe(403)
    membershipRole = 'EDITOR'

    // 8. Opus 5.5 re-review Important #3: bounded upstream reads (content-length > 10MB, chunked stream > 10MB, timeout -> 504, Drive alt=media -> 400).
    const altMediaRes = await post('/google/read', token, {
      provider: 'google-drive',
      path: 'files/file-1?alt=media',
    })

    expect(altMediaRes.status).toBe(400)
    expect(await altMediaRes.json()).toMatchObject({ code: 'invalid_google_read_path' })

    nextFetchHandler = () =>
      Promise.resolve(
        new Response('ok', {
          status: 200,
          headers: { 'content-length': String(11 * 1024 * 1024) },
        }),
      )
    const tooBigHeader = await post('/github/read', token, { path: '/repos/acme/app/issues' })

    expect(tooBigHeader.status).toBe(413)
    expect(upstreamCalls.at(-1)?.hasSignal).toBe(true)

    let streamCanceled = false
    let pulls = 0

    nextFetchHandler = () =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            pull(controller) {
              pulls += 1
              controller.enqueue(new Uint8Array(6 * 1024 * 1024))
            },
            cancel() {
              streamCanceled = true
            },
          }),
          { status: 200 },
        ),
      )
    const tooBigStream = await post('/github/read', token, { path: '/repos/acme/app/issues' })

    expect(tooBigStream.status).toBe(413)
    expect(streamCanceled).toBe(true)
    expect(pulls).toBeLessThanOrEqual(3)

    nextFetchHandler = () =>
      Promise.reject(new DOMException('The operation timed out.', 'TimeoutError'))
    const timedOut = await post('/github/read', token, { path: '/repos/acme/app/issues' })

    expect(timedOut.status).toBe(504)
    expect(await timedOut.json()).toMatchObject({ code: 'github_read_failed' })
  })
  test('closes the old Linear proxy while native Linear is on and reopens it when off', async () => {
    const token = await automatedToken('owner')
    const wsId = '64b000000000000000000077'

    conversation = {
      sessionId: 'conv-direct',
      userId: 'owner',
      teamId: TEAM,
      metadata: { source: 'app' },
      credentialAccess: {
        personalCredentialIds: ['linear'],
        linearWorkspaceIds: [wsId],
      },
    }
    process.env.MEXERICA_LINEAR = 'on'
    const personal = await post('/linear/graphql', token, { query: 'query { viewer { id } }' })

    expect(personal.status).toBe(403)
    expect(await personal.json()).toMatchObject({ code: 'linear_not_allowed' })
    const team = await post('/linear/graphql', token, {
      bindingId: wsId,
      query: 'query { viewer { id } }',
    })

    expect(team.status).toBe(403)
    expect(await team.json()).toMatchObject({ code: 'linear_not_allowed' })
    let bindingError: unknown = null

    try {
      await queryBindingGraphql(
        {
          get: (k: string) => (k === 'teamId' ? TEAM : { workspaceId: 'ws-1' }),
          req: { header: (h: string) => (h === 'Authorization' ? `Bearer ${token}` : undefined) },
        } as never,
        'query { viewer { id } }',
        {},
      )
    } catch (err) {
      bindingError = err
    }
    expect(bindingError).toBeInstanceOf(AppError)
    expect((bindingError as AppError).code).toBe('linear_not_allowed')
    expect(upstreamCalls).toHaveLength(0)

    process.env.MEXERICA_LINEAR = 'off'
    const reopened = await post('/linear/graphql', token, { query: 'query { viewer { id } }' })

    expect(reopened.status).toBe(200)
    expect(upstreamCalls).toHaveLength(1)
  })
})
