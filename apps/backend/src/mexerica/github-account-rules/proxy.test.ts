// MEP-1351: the GitHub proxies pick the member's account from the rules when the call names none.
import { afterAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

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
import type { PersonalCredential } from '@/models'

const TEAM = '64b000000000000000000099'
const OWNER = '64b000000000000000000011'
const fakeSeal = (plaintext: string) => ({ plaintext }) as unknown as EncryptedSecret

type Doc = Record<string, unknown>
const saved: PersonalCredential[] = []
const ruleDocs = new Map<string, Doc>()
const matches = (doc: Doc, filter: Doc) => Object.entries(filter).every(([k, v]) => doc[k] === v)

useTokenRevocation({
  isTokenRevoked: () => Promise.resolve(false),
  inheritRevocation: () => Promise.resolve(false),
})

useDb({
  db: () => ({
    collection: (name: string) => {
      if (name !== 'mexerica_github_account_rules') {
        return {
          findOne: () => Promise.resolve(null),
          find: () => ({ toArray: () => Promise.resolve([]) }),
        }
      }

      return {
        findOne: (filter: { _id: string }) =>
          Promise.resolve(ruleDocs.has(filter._id) ? { ...ruleDocs.get(filter._id) } : null),
        updateOne: (
          filter: { _id: string; revision?: number },
          update: { $set: Doc },
          options?: { upsert?: boolean },
        ) => {
          const existing = ruleDocs.get(filter._id)

          if (existing && filter.revision !== undefined && existing.revision !== filter.revision) {
            return Promise.resolve({ matchedCount: 0, modifiedCount: 0, upsertedCount: 0 })
          }
          if (!existing && !options?.upsert) {
            return Promise.resolve({ matchedCount: 0, modifiedCount: 0, upsertedCount: 0 })
          }
          ruleDocs.set(filter._id, { ...(existing ?? {}), ...update.$set })

          return Promise.resolve({
            matchedCount: existing ? 1 : 0,
            modifiedCount: existing ? 1 : 0,
            upsertedCount: existing ? 0 : 1,
          })
        },
      }
    },
  }),
})

useModels({
  personalCredentials: () =>
    ({
      find: (filter: Doc) => ({
        toArray: () => Promise.resolve(saved.filter((doc) => matches({ ...doc }, filter))),
      }),
    }) as never,
})

useByosSecrets({
  encryptGithubSecret: fakeSeal,
  decryptGithubSecret: (envelope: EncryptedSecret) =>
    (envelope as unknown as { plaintext: string }).plaintext,
  encryptLinearSecret: fakeSeal,
  decryptLinearSecret: (envelope: EncryptedSecret) =>
    (envelope as unknown as { plaintext: string }).plaintext,
})

useIdentity({
  getNuphosUserById: (id: string) =>
    Promise.resolve({ id, name: 'Ana Exemplo', email: 'ana@example.test', username: 'ana' }),
  getTeamMembership: (_userId: string, teamId: string) =>
    Promise.resolve({ role: 'EDITOR', team: { id: teamId, name: 'Acme' } }),
})

let conversation: Doc | null = null

useAgentDb({
  getConversationBySessionId: () => Promise.resolve(conversation),
  credentialSource: (conv: unknown) => Promise.resolve(conv),
})

const directToken = () =>
  mintPreviewMcpToken({
    apiOrigin: 'https://unit-test.invalid',
    userId: OWNER,
    conversationOwnerUserId: OWNER,
    sessionId: 'conv-direct',
    teamId: TEAM,
    humanTurn: true,
    provenance: 'owner_direct',
    ownerRequestId: 'req-direct-1',
  })

const app = new Hono()

app.onError((error, c) =>
  error instanceof AppError
    ? c.json({ code: error.code, message: error.message }, error.status as 400)
    : c.json({ code: 'internal' }, 500),
)
app.route('/personal-credentials', personalCredentialTokenRoutes)

const post = (path: string, token: string, body: unknown) =>
  app.request(`/personal-credentials${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

function grant(login: string, token: string, extra: Partial<PersonalCredential> = {}) {
  const _id = new ObjectId()

  return {
    _id,
    userId: OWNER,
    provider: 'github' as const,
    providerUserId: login,
    login,
    encryptedAccessToken: fakeSeal(token),
    encryptedRefreshToken: null,
    accessTokenExpiresAt: new Date(Date.now() + 60 * 60_000),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...extra,
  }
}

const upstreamCalls: { url: string; auth: string | null }[] = []
const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(((
  input: string | URL | Request,
  init?: RequestInit,
) => {
  const url = String(input instanceof Request ? input.url : input)
  const headers = new Headers(init?.headers)

  upstreamCalls.push({ url, auth: headers.get('authorization') })

  return Promise.resolve(Response.json({ id: 'upstream-1', ok: true }, { status: 200 }))
}) as unknown as typeof fetch)

afterAll(() => fetchSpy.mockRestore())

let work: PersonalCredential
let home: PersonalCredential
let workId: string
let homeId: string

const setRules = (rules: Partial<Doc>) => {
  ruleDocs.set(`${TEAM}:${OWNER}`, {
    _id: `${TEAM}:${OWNER}`,
    teamId: TEAM,
    userId: OWNER,
    enabled: true,
    defaultConnectionId: null,
    exceptions: [],
    revision: 1,
    updatedAt: new Date(),
    ...rules,
  })
}

const writeBody = (extra: Doc = {}) => ({
  owner: 'acme',
  repo: 'app',
  target: 'issue_comment',
  number: 42,
  payload: { body: 'LGTM' },
  ...extra,
})

beforeEach(() => {
  delete process.env.MEXERICA_GITHUB_ACCOUNT_RULES
  upstreamCalls.length = 0
  ruleDocs.clear()
  work = grant('work', 'gh-work')
  home = grant('home', 'gh-home')
  workId = work._id.toHexString()
  homeId = home._id.toHexString()
  saved.splice(0, saved.length, work, home)
  conversation = {
    sessionId: 'conv-direct',
    userId: OWNER,
    teamId: TEAM,
    metadata: { source: 'app' },
    claudeCodePreviewContext: {
      activeTurnKey: 'req-direct-1',
      directTurnNonce: 'req-direct-1',
      activeTurnOrigin: 'user',
      activeTurnHuman: true,
      ownerRequestId: 'msg-1',
    },
    credentialAccess: { personalCredentialIds: ['github'] },
  }
})

describe.skipIf(false)('GitHub account rules in the proxies (MEP-1351)', () => {
  test('write and read use the owner rule without connectionId', async () => {
    setRules({ exceptions: [{ scope: 'owner', target: 'acme', connectionId: homeId }] })
    const token = await directToken()
    const write = await post('/github/write', token, writeBody())

    expect(write.status).toBe(200)
    expect(upstreamCalls.at(-1)?.auth).toBe('Bearer gh-home')
    const read = await post('/github/read', token, { path: '/repos/ACME/app/issues' })

    expect(read.status).toBe(200)
    expect(upstreamCalls.at(-1)?.auth).toBe('Bearer gh-home')
  })

  test('a repo rule beats the owner rule for reads and writes', async () => {
    setRules({
      exceptions: [
        { scope: 'owner', target: 'acme', connectionId: 'missing' },
        { scope: 'repo', target: 'acme/app', connectionId: workId },
      ],
    })
    const token = await directToken()

    expect((await post('/github/write', token, writeBody())).status).toBe(200)
    expect(upstreamCalls.at(-1)?.auth).toBe('Bearer gh-work')
    expect((await post('/github/read', token, { path: '/repos/acme/app/pulls' })).status).toBe(200)
    expect(upstreamCalls.at(-1)?.auth).toBe('Bearer gh-work')
  })

  test('an owner rule applies to owner-only reads of /orgs and /users', async () => {
    setRules({
      defaultConnectionId: workId,
      exceptions: [{ scope: 'owner', target: 'acme', connectionId: homeId }],
    })
    const token = await directToken()

    expect((await post('/github/read', token, { path: '/orgs/ACME/repos' })).status).toBe(200)
    expect(upstreamCalls.at(-1)?.auth).toBe('Bearer gh-home')
    expect((await post('/github/read', token, { path: '/users/acme/repos' })).status).toBe(200)
    expect(upstreamCalls.at(-1)?.auth).toBe('Bearer gh-home')
    expect((await post('/github/read', token, { path: '/orgs/other/repos' })).status).toBe(200)
    expect(upstreamCalls.at(-1)?.auth).toBe('Bearer gh-work')
  })

  test('the default rule is used when the read path has no repository', async () => {
    setRules({ defaultConnectionId: homeId })
    const token = await directToken()
    const read = await post('/github/read', token, { path: '/user' })

    expect(read.status).toBe(200)
    expect(upstreamCalls.at(-1)?.auth).toBe('Bearer gh-home')
  })

  test('an explicit connectionId always wins over the rules', async () => {
    setRules({ exceptions: [{ scope: 'owner', target: 'acme', connectionId: homeId }] })
    const token = await directToken()

    expect((await post('/github/write', token, writeBody({ connectionId: workId }))).status).toBe(
      200,
    )
    expect(upstreamCalls.at(-1)?.auth).toBe('Bearer gh-work')
    expect(
      (
        await post('/github/read', token, {
          path: '/repos/acme/app/issues',
          connectionId: workId,
        })
      ).status,
    ).toBe(200)
    expect(upstreamCalls.at(-1)?.auth).toBe('Bearer gh-work')
  })

  test('a stale rule asks which account to use: two live accounts answer 409', async () => {
    setRules({ exceptions: [{ scope: 'owner', target: 'acme', connectionId: 'missing' }] })
    const token = await directToken()
    const write = await post('/github/write', token, writeBody())

    expect(write.status).toBe(409)
    expect(await write.json()).toMatchObject({ code: 'personal_credential_account_required' })
    const read = await post('/github/read', token, { path: '/repos/acme/app/issues' })

    expect(read.status).toBe(409)
    expect(await read.json()).toMatchObject({ code: 'personal_credential_account_required' })
  })

  test('a stale rule asks even when only one other account is left', async () => {
    saved.splice(0, saved.length, work)
    setRules({ exceptions: [{ scope: 'owner', target: 'acme', connectionId: homeId }] })
    const token = await directToken()
    const write = await post('/github/write', token, writeBody())

    expect(write.status).toBe(409)
    expect(await write.json()).toMatchObject({ code: 'personal_credential_account_required' })
    expect(upstreamCalls).toHaveLength(0)
  })

  test('an empty connectionId does not skip the rules or the stale check', async () => {
    saved.splice(0, saved.length, work)
    setRules({ exceptions: [{ scope: 'owner', target: 'acme', connectionId: homeId }] })
    const token = await directToken()
    const write = await post('/github/write', token, writeBody({ connectionId: '' }))

    expect(write.status).toBe(409)
    const read = await post('/github/read', token, { path: '/repos/acme/app', connectionId: '' })

    expect(read.status).toBe(409)
    expect(upstreamCalls).toHaveLength(0)
  })

  test('dot-only owner or repository names are refused before any account is chosen', async () => {
    const token = await directToken()

    expect((await post('/github/write', token, writeBody({ repo: '..' }))).status).toBe(400)
    expect((await post('/github/write', token, writeBody({ owner: '.' }))).status).toBe(400)
    expect(upstreamCalls).toHaveLength(0)
  })

  test('a rule change between two calls takes effect on the next call', async () => {
    setRules({ exceptions: [{ scope: 'owner', target: 'acme', connectionId: workId }] })
    const token = await directToken()

    expect((await post('/github/write', token, writeBody())).status).toBe(200)
    expect(upstreamCalls.at(-1)?.auth).toBe('Bearer gh-work')
    setRules({ exceptions: [{ scope: 'owner', target: 'acme', connectionId: homeId }] })
    expect((await post('/github/write', token, writeBody())).status).toBe(200)
    expect(upstreamCalls.at(-1)?.auth).toBe('Bearer gh-home')
  })

  test('disabled member rules and the server switch off keep today 409', async () => {
    setRules({
      enabled: false,
      exceptions: [{ scope: 'owner', target: 'acme', connectionId: homeId }],
    })
    const token = await directToken()
    const disabled = await post('/github/write', token, writeBody())

    expect(disabled.status).toBe(409)
    setRules({ exceptions: [{ scope: 'owner', target: 'acme', connectionId: homeId }] })
    process.env.MEXERICA_GITHUB_ACCOUNT_RULES = 'false'
    const flagOff = await post('/github/read', token, { path: '/repos/acme/app/issues' })

    expect(flagOff.status).toBe(409)
  })
})
