// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { AppError } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useByosSecrets } from '@/lib/test/doubles/byos-secrets'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useModels } from '@/lib/test/doubles/models'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'
import { personalCredentialTokenRoutes } from '@/routes/personal-credential-handouts'

import type { EncryptedSecret } from '@/lib/byos/secrets'

useTokenRevocation({
  isTokenRevoked: () => Promise.resolve(false),
  inheritRevocation: () => Promise.resolve(false),
})

const TEAM = '64b000000000000000000099'
const fakeSeal = (plaintext: string) => ({ plaintext }) as unknown as EncryptedSecret

type Doc = Record<string, unknown>

const saved: Doc[] = []
const matches = (doc: Doc, filter: Doc) => Object.entries(filter).every(([k, v]) => doc[k] === v)

useDb({
  db: () => ({
    collection: () => ({
      findOne: () => Promise.resolve(null),
      find: () => ({ toArray: () => Promise.resolve([]) }),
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
        googleOAuthClient: { clientId: 'cid', encryptedClientSecret: fakeSeal('sec') },
      }),
  }),
})
useByosSecrets({
  decryptGithubSecret: (e: EncryptedSecret) => (e as unknown as { plaintext: string }).plaintext,
  decryptLinearSecret: (e: EncryptedSecret) => (e as unknown as { plaintext: string }).plaintext,
})
useIdentity({
  getNuphosUserById: (id: string) =>
    Promise.resolve(
      id === 'teammate'
        ? { id, name: 'Bob [Admin]', email: 'bob@acme.test', username: 'bob' }
        : { id, name: 'Owner', email: 'owner@acme.test', username: 'owner' },
    ),
  getTeamMembership: (_userId: string, teamId: string) =>
    Promise.resolve({ role: 'MEMBER', team: { id: teamId, name: 'Acme' } }),
})

let conversation: Doc | null = null

useAgentDb({ getConversationBySessionId: () => Promise.resolve(conversation) })

const upstreamCalls: { url: string; method: string; auth: string | null; body: unknown }[] = []
const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(((
  input: string | URL | Request,
  init?: RequestInit,
) => {
  const url = String(input instanceof Request ? input.url : input)
  const headers = new Headers(init?.headers)

  upstreamCalls.push({
    url,
    method: init?.method ?? 'GET',
    auth: headers.get('authorization'),
    body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : null,
  })

  return Promise.resolve(Response.json({ id: 'upstream-1', ok: true }))
}) as unknown as typeof fetch)

const prevDirectOAuth = config.byos.mexericaGoogleDirectOAuth

config.byos.mexericaGoogleDirectOAuth = true

afterAll(() => {
  config.byos.mexericaGoogleDirectOAuth = prevDirectOAuth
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
  upstreamCalls.length = 0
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
    claudeCodePreviewContext: { ownerRequestId: 'req-direct-1' },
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

    // Invalid, multipart, or base64-encoded rawMime is rejected on non-direct turn.
    for (const rawMime of [
      'NoSeparator',
      'To: a@b.test\r\nContent-Type: multipart/alternative; boundary=x\r\n\r\n--x--\r\n',
      'To: a@b.test\r\nContent-Type: text/plain\r\nContent-Transfer-Encoding: base64\r\n\r\nSGk=',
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

    // Unstampable or aliased destructive mutation is blocked fail-closed.
    const delRes = await post('/linear/graphql', token, {
      query: 'mutation { a: issueDelete(id: "ISS-1") { success } }',
      variables: { input: { body: 'decoy' } },
    })

    expect(delRes.status).toBe(403)
    expect(await delRes.json()).toMatchObject({ code: 'provenance_stamp_required' })

    // Inline hardcoded mutation (even with an unused decoy variable) is blocked.
    const inlineRes = await post('/linear/graphql', token, {
      query: 'mutation { commentCreate(input: { issueId: "1", body: "inline" }) { success } }',
      variables: { input: { body: 'decoy-unused' } },
    })

    expect(inlineRes.status).toBe(403)
  })

  test('POST /github/write stamps comments/issues with Markdown escaping and blocks empty non-direct writes', async () => {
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

    const noBody = await post('/github/write', token, {
      owner: 'acme',
      repo: 'app',
      target: 'issue',
      payload: { title: 'No body' },
    })

    expect(noBody.status).toBe(403)
    expect(await noBody.json()).toMatchObject({ code: 'provenance_stamp_required' })
  })
})
