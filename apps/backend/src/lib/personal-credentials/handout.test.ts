// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { GithubApiError } from '@/lib/byos/github-http'
import { useByosSecrets } from '@/lib/test/doubles/byos-secrets'
import { useModels } from '@/lib/test/doubles/models'
import { usePersonalCredentialsGithub } from '@/lib/test/doubles/personal-credentials-github'

import { chooseCredential } from './choose'
import {
  ownPersonalCredentialOptions,
  personalGithubToken,
  personalGoogleToken,
  personalLinearToken,
} from './handout'

import type { ProviderTokens } from './github'
import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { PersonalCredential } from '@/models'

let rows: PersonalCredential[] = []
let visibleInstallations: number[] = []
let refreshResult: () => Promise<ProviderTokens>

const matches = (row: PersonalCredential, filter: Record<string, unknown>) =>
  Object.entries(filter).every(([key, value]) => {
    const actual = (row as Record<string, unknown>)[key]

    if (value instanceof ObjectId || value instanceof Date) return String(actual) === String(value)

    return actual === value
  })

const TEAM = new ObjectId().toHexString()
let teamClient: { clientId: string; encryptedClientSecret: EncryptedSecret } | null = null

useModels({
  teamByosBindings: () =>
    ({
      findOne: (filter: { _id: ObjectId }) =>
        Promise.resolve(
          filter._id.toHexString() === TEAM && teamClient
            ? { googleOAuthClient: teamClient }
            : null,
        ),
    }) as never,
  personalCredentials: () =>
    ({
      findOne: (filter: Record<string, unknown>) =>
        Promise.resolve(rows.find((row) => matches(row, filter)) ?? null),
      find: (filter: Record<string, unknown>) => ({
        toArray: () => Promise.resolve(rows.filter((row) => matches(row, filter))),
      }),
      updateOne: (
        filter: Record<string, unknown>,
        update: { $set: Partial<PersonalCredential>; $unset?: Record<string, true> },
      ) => {
        rows = rows.map((row) => {
          if (!matches(row, filter)) return row
          const next: Record<string, unknown> = { ...row, ...update.$set }

          for (const key of Object.keys(update.$unset ?? {})) delete next[key]

          return next as unknown as PersonalCredential
        })

        return Promise.resolve({})
      },
    }) as never,
})
const fakeSeal = (plaintext: string) => ({ plaintext }) as unknown as EncryptedSecret
const fakeOpen = (envelope: EncryptedSecret) =>
  (envelope as unknown as { plaintext: string }).plaintext

useByosSecrets({
  encryptGithubSecret: fakeSeal,
  decryptGithubSecret: fakeOpen,
  decryptGoogleOAuthClientSecret: fakeOpen,
  encryptLinearSecret: fakeSeal,
  decryptLinearSecret: fakeOpen,
})
usePersonalCredentialsGithub({
  githubUserInstallationIds: () => Promise.resolve(visibleInstallations),
  refreshGithubToken: () => refreshResult(),
})

const sealed = fakeSeal

function credential(overrides: Partial<PersonalCredential>): PersonalCredential {
  const now = new Date()

  return {
    _id: new ObjectId(),
    userId: 'user-1',
    provider: 'github',
    providerUserId: '42',
    login: 'octocat',
    encryptedAccessToken: sealed('ghu_access'),
    encryptedRefreshToken: sealed('ghr_refresh'),
    accessTokenExpiresAt: new Date(Date.now() + 60 * 60_000),
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

const UNAVAILABLE = { status: 503, code: 'personal_credential_unavailable' }
const RECONNECT = { status: 409, code: 'personal_credential_reconnect_required' }

beforeEach(() => {
  rows = []
  visibleInstallations = []
  refreshResult = () => Promise.reject(new Error('unexpected refresh'))
})

describe('personalGithubToken', () => {
  test('returns the member token only for an installation they can see', async () => {
    rows = [credential({})]
    visibleInstallations = [7]

    expect(await personalGithubToken('user-1', 7)).toMatchObject({
      token: 'ghu_access',
      login: 'octocat',
    })
    expect(await personalGithubToken('user-1', 8)).toBeNull()
    expect(await personalGithubToken('user-2', 7)).toBeNull()
  })

  test('refreshes an expiring token and stores the rotated pair', async () => {
    rows = [credential({ userId: 'user-3', accessTokenExpiresAt: new Date(Date.now() + 60_000) })]
    visibleInstallations = [7]
    const expiresAt = new Date(Date.now() + 8 * 60 * 60_000)

    refreshResult = () =>
      Promise.resolve({ accessToken: 'ghu_new', refreshToken: 'ghr_new', expiresAt })

    expect(await personalGithubToken('user-3', 7)).toMatchObject({ token: 'ghu_new', expiresAt })
    expect(rows[0]?.encryptedAccessToken).toEqual(sealed('ghu_new'))
    expect(rows[0]?.encryptedRefreshToken).toEqual(sealed('ghr_new'))
  })

  test('a successful refresh clears a reconnect flag a losing replica set meanwhile', async () => {
    rows = [credential({ userId: 'user-4', accessTokenExpiresAt: new Date(Date.now() - 1000) })]
    visibleInstallations = [7]
    const expiresAt = new Date(Date.now() + 8 * 60 * 60_000)

    refreshResult = () => {
      rows = rows.map((row) => ({ ...row, reconnectRequiredAt: new Date() }))

      return Promise.resolve({ accessToken: 'ghu_won', refreshToken: 'ghr_won', expiresAt })
    }

    expect(await personalGithubToken('user-4', 7)).toMatchObject({ token: 'ghu_won' })
    expect(rows[0]?.reconnectRequiredAt).toBeUndefined()
    expect(await personalGithubToken('user-4', 7)).toMatchObject({ token: 'ghu_won' })
  })

  test('keeps the grant through transient, malformed, or non-revocation refresh failures without flagging it', async () => {
    rows = [credential({ userId: 'user-5', accessTokenExpiresAt: new Date(Date.now() - 1000) })]

    for (const error of [
      new Error('fetch failed'),
      new GithubApiError(503, 'unavailable', 'invalid_grant'),
      new GithubApiError(429, 'rate limited', 'invalid_token'),
      new GithubApiError(408, 'timeout', 'bad_refresh_token'),
      new GithubApiError(502, 'GitHub oauth/access_token failed: 200'),
      new GithubApiError(200, 'GitHub oauth/access_token failed: 200'),
      new GithubApiError(400, 'bad request'),
      new GithubApiError(400, 'invalid_request', 'invalid_request'),
      new GithubApiError(401, 'invalid_client', 'invalid_client'),
    ]) {
      refreshResult = () => Promise.reject(error)
      await expect(personalGithubToken('user-5', 7)).rejects.toMatchObject(UNAVAILABLE)
    }
    expect(rows).toHaveLength(1)
    expect(rows[0]?.reconnectRequiredAt).toBeUndefined()
  })

  test('flags a GitHub HTTP 200 bad_refresh_token response', async () => {
    rows = [credential({ userId: 'user-6b', accessTokenExpiresAt: new Date(Date.now() - 1000) })]
    refreshResult = () =>
      Promise.reject(
        new GithubApiError(
          200,
          'GitHub oauth/access_token failed: bad_refresh_token',
          'bad_refresh_token',
        ),
      )

    await expect(personalGithubToken('user-6b', 7)).rejects.toMatchObject(RECONNECT)
    expect(rows[0]?.reconnectRequiredAt).toBeInstanceOf(Date)
  })

  test('flags a refused grant, keeps it, and stops calling the provider', async () => {
    rows = [credential({ userId: 'user-6', accessTokenExpiresAt: new Date(Date.now() - 1000) })]
    let calls = 0

    refreshResult = () => {
      calls += 1

      return Promise.reject(new GithubApiError(400, 'bad_refresh_token'))
    }
    await expect(personalGithubToken('user-6', 7)).rejects.toMatchObject(RECONNECT)
    await expect(personalGithubToken('user-6', 7)).rejects.toMatchObject(RECONNECT)
    expect(calls).toBe(1)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.reconnectRequiredAt).toBeInstanceOf(Date)
    expect((await ownPersonalCredentialOptions('user-6', TEAM))[0]?.status).toBe(
      'reconnect_required',
    )
  })

  test('an account with unknown access stops the call; one to reconnect does not hide a live one', async () => {
    const live = credential({ userId: 'user-8' })
    const other = credential({
      userId: 'user-8',
      providerUserId: '43',
      accessTokenExpiresAt: new Date(Date.now() - 1000),
    })

    rows = [live, other]
    visibleInstallations = [7]
    refreshResult = () => Promise.reject(new Error('fetch failed'))
    await expect(personalGithubToken('user-8', 7)).rejects.toMatchObject(UNAVAILABLE)

    refreshResult = () => Promise.reject(new GithubApiError(400, 'bad_refresh_token'))
    expect(await personalGithubToken('user-8', 7)).toMatchObject({ token: 'ghu_access' })
  })

  test('an account disconnected while it was refreshed counts as not connected', async () => {
    rows = [credential({ userId: 'user-9', accessTokenExpiresAt: new Date(Date.now() - 1000) })]
    refreshResult = () => {
      rows = []

      return Promise.reject(new Error('fetch failed'))
    }

    expect(await personalGithubToken('user-9', 7)).toBeNull()
  })

  test('a dead account does not make the live one ask for connectionId', async () => {
    const dead = credential({ userId: 'user-7', reconnectRequiredAt: new Date() })
    const live = credential({ userId: 'user-7', providerUserId: '43', login: 'other' })

    expect(chooseCredential([dead, live])).toBe(live)
    expect(chooseCredential([dead])).toBeNull()
    expect(chooseCredential([dead, live], dead._id.toHexString())).toBe(dead)
  })
})

describe('personalLinearToken', () => {
  test('applies only to the workspace the member connected', async () => {
    rows = [
      credential({
        provider: 'linear',
        workspaceId: 'org-1',
        encryptedAccessToken: sealed('lin_access'),
        accessTokenExpiresAt: null,
      }),
    ]

    expect(await personalLinearToken('user-1', 'org-1')).toMatchObject({ token: 'lin_access' })
    expect(await personalLinearToken('user-1', 'org-2')).toBeNull()
  })

  test('an account of this workspace that cannot be used is an error, never null', async () => {
    const linear = { ...config.byos.linear }
    const row = credential({
      provider: 'linear',
      workspaceId: 'org-1',
      accessTokenExpiresAt: new Date(Date.now() - 1000),
    })

    Object.assign(config.byos.linear, { clientId: 'client', clientSecret: 'secret' })
    spyOn(globalThis, 'fetch').mockImplementationOnce((() =>
      Promise.reject(new TypeError('fetch failed'))) as unknown as typeof fetch)
    try {
      rows = [row]
      await expect(personalLinearToken('user-1', 'org-1')).rejects.toMatchObject(UNAVAILABLE)
      expect(rows[0]?.reconnectRequiredAt).toBeUndefined()
      expect(await personalLinearToken('user-1', 'org-2')).toBeNull()
      for (const dead of [{ reconnectRequiredAt: new Date() }, { encryptedRefreshToken: null }]) {
        rows = [{ ...row, ...dead }]
        await expect(personalLinearToken('user-1', 'org-1')).rejects.toMatchObject(RECONNECT)
      }
      const second = credential({ provider: 'linear', workspaceId: 'org-1', login: 'second' })

      rows = [{ ...row, reconnectRequiredAt: new Date() }, second]
      expect(await personalLinearToken('user-1', 'org-1')).toMatchObject({ login: 'second' })
    } finally {
      Object.assign(config.byos.linear, linear)
    }
  })
})

describe('ownPersonalCredentialOptions', () => {
  test('Microsoft lists both accounts of this team and omits unscoped grants', async () => {
    rows = [
      credential({ provider: 'outlook', login: 'one', teamId: TEAM }),
      credential({ provider: 'outlook', login: 'two', teamId: TEAM }),
      credential({ provider: 'outlook', login: 'other', teamId: 'other' }),
      credential({ provider: 'outlook', login: 'unknown' }),
    ]
    expect((await ownPersonalCredentialOptions('user-1', TEAM)).map((c) => c.login)).toEqual([
      'one',
      'two',
    ])
  })

  test('offers every own credential, Google ones only in the team that issued them', async () => {
    const other = new ObjectId().toHexString()

    rows = [
      credential({ provider: 'github', login: 'octocat' }),
      credential({ provider: 'linear', login: 'Octo Cat' }),
      credential({ provider: 'gmail', login: 'octo@example.com', teamId: TEAM }),
      credential({ provider: 'google-calendar', login: 'octo@example.com', teamId: TEAM }),
      credential({ provider: 'google-drive', login: 'octo@example.com', teamId: other }),
      credential({ userId: 'user-2', provider: 'gmail', teamId: TEAM }),
    ]

    const options = await ownPersonalCredentialOptions('user-1', TEAM)

    expect(options.map(({ provider, login, status }) => ({ provider, login, status }))).toEqual([
      { provider: 'github', login: 'octocat', status: 'connected' },
      { provider: 'linear', login: 'Octo Cat', status: 'connected' },
      { provider: 'gmail', login: 'octo@example.com', status: 'connected' },
      { provider: 'google-calendar', login: 'octo@example.com', status: 'connected' },
    ])
  })
})

describe('personalGoogleToken', () => {
  const fetchSpy = spyOn(globalThis, 'fetch')
  let directOAuth: boolean
  let answer: () => Promise<Response>
  let requested: URLSearchParams | null = null

  fetchSpy.mockImplementation(((_url: string, init?: RequestInit) => {
    requested = new URLSearchParams((init?.body as string | undefined) ?? '')

    return answer()
  }) as unknown as typeof fetch)
  afterAll(() => fetchSpy.mockRestore())
  afterEach(() => {
    config.byos.mexericaGoogleDirectOAuth = directOAuth
  })
  beforeEach(() => {
    directOAuth = config.byos.mexericaGoogleDirectOAuth
    config.byos.mexericaGoogleDirectOAuth = true
    teamClient = {
      clientId: 'team.apps.googleusercontent.com',
      encryptedClientSecret: sealed('team-secret'),
    }
    requested = null
  })

  const expired = (userId: string) =>
    credential({
      userId,
      provider: 'gmail',
      teamId: TEAM,
      accessTokenExpiresAt: new Date(Date.now() - 1000),
    })

  test('only a grant issued through this team applies', async () => {
    rows = [credential({ provider: 'gmail', teamId: TEAM, encryptedAccessToken: sealed('mail') })]

    expect(await personalGoogleToken('user-1', 'gmail', TEAM)).toMatchObject({ token: 'mail' })
    expect(await personalGoogleToken('user-1', 'gmail', new ObjectId().toHexString())).toBeNull()
  })

  test('the disabled path does not refresh or remove an expired grant', async () => {
    const row = expired('user-1')

    rows = [row]
    config.byos.mexericaGoogleDirectOAuth = false

    await expect(personalGoogleToken('user-1', 'gmail', TEAM)).rejects.toMatchObject({
      code: 'google_direct_oauth_disabled',
    })
    expect(requested).toBeNull()
    expect(rows).toEqual([row])
  })

  test('refreshes with the team’s own client and keeps the stored refresh token', async () => {
    rows = [expired('g-3')]
    answer = () => Promise.resolve(Response.json({ access_token: 'ya29_new', expires_in: 3599 }))

    expect(await personalGoogleToken('g-3', 'gmail', TEAM)).toMatchObject({ token: 'ya29_new' })
    expect(requested?.get('client_id')).toBe('team.apps.googleusercontent.com')
    expect(requested?.get('client_secret')).toBe('team-secret')
    expect(rows[0]?.encryptedRefreshToken).toEqual(sealed('ghr_refresh'))
  })

  test.each([
    { label: 'invalid_grant', body: { error: 'invalid_grant' } },
    { label: 'invalid_token', body: { error: 'invalid_token' } },
    {
      label: 'invalid_request with token revocation description',
      body: { error: 'invalid_request', error_description: 'The refresh token has expired.' },
    },
  ])('flags and keeps the grant when Google answers $label', async ({ label, body }) => {
    rows = [expired(`g-${label}`)]
    answer = () => Promise.resolve(Response.json(body, { status: 400 }))

    expect(await personalGoogleToken(`g-${label}`, 'gmail', TEAM)).toBeNull()
    expect(rows).toHaveLength(1)
    expect(rows[0]?.reconnectRequiredAt).toBeInstanceOf(Date)
  })

  test.each([
    { label: 'invalid_client', status: 401, body: { error: 'invalid_client' } },
    { label: 'bare 400 without error code', status: 400, body: {} },
    { label: 'bare 401 without error code', status: 401, body: {} },
    { label: 'bare invalid_request', status: 400, body: { error: 'invalid_request' } },
    {
      label: 'GitHub-only bad_refresh_token',
      status: 400,
      body: { error: 'bad_refresh_token' },
    },
    { label: '503 with invalid_grant', status: 503, body: { error: 'invalid_grant' } },
    { label: '429 with invalid_token', status: 429, body: { error: 'invalid_token' } },
    { label: '408 with invalid_grant', status: 408, body: { error: 'invalid_grant' } },
  ])('does not flag the grant when Google answers $label', async ({ label, status, body }) => {
    rows = [expired(`g-nonrevoked-${label}`)]
    answer = () => Promise.resolve(Response.json(body, { status }))

    expect(await personalGoogleToken(`g-nonrevoked-${label}`, 'gmail', TEAM)).toBeNull()
    expect(rows).toHaveLength(1)
    expect(rows[0]?.reconnectRequiredAt).toBeUndefined()
  })

  test('keeps the grant through a network error, a 5xx, a rate limit and a missing client', async () => {
    rows = [expired('g-2')]

    for (const next of [
      () => Promise.reject(new TypeError('fetch failed')),
      () => Promise.resolve(Response.json({ error: 'backend_error' }, { status: 503 })),
      () => Promise.resolve(Response.json({ error: 'rate_limit_exceeded' }, { status: 429 })),
    ]) {
      answer = next
      expect(await personalGoogleToken('g-2', 'gmail', TEAM)).toBeNull()
    }
    teamClient = null
    requested = null
    expect(await personalGoogleToken('g-2', 'gmail', TEAM)).toBeNull()
    expect(requested).toBeNull()
    expect(rows).toHaveLength(1)
  })
})
