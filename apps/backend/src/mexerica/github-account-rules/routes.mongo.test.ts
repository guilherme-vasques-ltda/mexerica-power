import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'
import { personalCredentials } from '@/models'

import type { PersonalCredential } from '@/models'

const team = new ObjectId()
const secondTeam = new ObjectId()
const alice = new ObjectId().toHexString()
const bob = new ObjectId().toHexString()
const path = `/teams/${team.toHexString()}/mexerica/github-account-rules`
const originalFlag = process.env.MEXERICA_GITHUB_ACCOUNT_RULES
const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
let app: typeof import('@/index-app').app
let aliceFirst: PersonalCredential
let aliceSecond: PersonalCredential
let aliceLinear: PersonalCredential
let bobAccount: PersonalCredential

if (mongoEnabled) {
  const { useIdentity } = await import('@/lib/test/doubles/identity')

  useIdentity({
    authenticateToken: (token: string) =>
      Promise.resolve(
        [alice, bob].includes(token)
          ? { user: { id: token, email: 'fixture@example.com', name: 'Fixture' } }
          : null,
      ),
    getTeamMembership: (userId, teamId) =>
      Promise.resolve(
        [alice, bob].includes(userId) &&
          (teamId === team.toHexString() || teamId === secondTeam.toHexString())
          ? { role: 'EDITOR' }
          : null,
      ),
  })
  app = (await import('@/index-app')).app
}

function credential(userId: string, login: string, provider = 'github'): PersonalCredential {
  const _id = new ObjectId()

  return {
    _id,
    userId,
    login,
    provider: provider as PersonalCredential['provider'],
    providerUserId: _id.toHexString(),
    encryptedRefreshToken: null,
    accessTokenExpiresAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  }
}

const request = (user: string, body?: object, method = body ? 'PUT' : 'GET') =>
  app.request(path, {
    method,
    headers: { Authorization: `Bearer ${user}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

const githubAccounts = (user: string) => [
  {
    id: user === alice ? aliceFirst._id.toHexString() : bobAccount._id.toHexString(),
    login: user === alice ? 'ana-souza' : 'bob',
  },
  ...(user === alice ? [{ id: aliceSecond._id.toHexString(), login: 'acme-labs' }] : []),
]

describe.skipIf(!mongoEnabled)('GitHub account rules API with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    aliceFirst = credential(alice, 'ana-souza')
    aliceSecond = credential(alice, 'acme-labs')
    aliceLinear = credential(alice, 'ana-linear', 'linear')
    bobAccount = credential(bob, 'bob')
    await personalCredentials().insertMany([aliceFirst, aliceSecond, aliceLinear, bobAccount])
  })

  beforeEach(async () => {
    delete process.env.MEXERICA_GITHUB_ACCOUNT_RULES
    await db()
      .collection('mexerica_github_account_rules')
      .deleteMany({ teamId: team.toHexString() })
  })

  afterAll(async () => {
    if (originalFlag === undefined) delete process.env.MEXERICA_GITHUB_ACCOUNT_RULES
    else process.env.MEXERICA_GITHUB_ACCOUNT_RULES = originalFlag
    await personalCredentials().deleteMany({ userId: { $in: [alice, bob] } })
    await db()
      .collection('mexerica_github_account_rules')
      .deleteMany({ teamId: team.toHexString() })
    await closeDb()
  })

  test('GET answers the defaults and only the member own GitHub accounts', async () => {
    const res = await request(alice)

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      rules: { enabled: true, defaultConnectionId: null, exceptions: [], revision: 0 },
      accounts: githubAccounts(alice).map((account) => ({ ...account, status: 'connected' })),
      status: { default: null, exceptions: [] },
    })
    const bobRes = await request(bob)

    expect(await bobRes.json()).toMatchObject({
      rules: { enabled: true, defaultConnectionId: null, exceptions: [], revision: 0 },
      accounts: [{ id: bobAccount._id.toHexString(), login: 'bob', status: 'connected' }],
    })
  })

  test('PUT saves lowercased targets and bumps the revision', async () => {
    const res = await request(alice, {
      enabled: true,
      defaultConnectionId: aliceSecond._id.toHexString(),
      exceptions: [
        { scope: 'owner', target: 'ACME', connectionId: aliceFirst._id.toHexString() },
        { scope: 'repo', target: 'Acme/App', connectionId: aliceSecond._id.toHexString() },
      ],
      revision: 0,
    })

    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      rules: {
        revision: number
        defaultConnectionId: string
        exceptions: { target: string }[]
      }
      status: { default: string; exceptions: string[] }
    }

    expect(body.rules.revision).toBe(1)
    expect(body.rules.exceptions.map((rule) => rule.target)).toEqual(['acme', 'acme/app'])
    expect(body.status).toEqual({ default: 'ok', exceptions: ['ok', 'ok'] })
    const stored = await db()
      .collection<{ _id: string }>('mexerica_github_account_rules')
      .findOne({ _id: `${team.toHexString()}:${alice}` })

    expect(stored).toMatchObject({
      revision: 1,
      exceptions: [
        { scope: 'owner', target: 'acme', connectionId: aliceFirst._id.toHexString() },
        { scope: 'repo', target: 'acme/app', connectionId: aliceSecond._id.toHexString() },
      ],
    })
  })

  test('PUT rejects bad targets, duplicates, unknown accounts and another member account', async () => {
    const base = {
      enabled: true,
      defaultConnectionId: null,
      exceptions: [],
      revision: 0,
    }
    const cases: [object, number, string?][] = [
      [
        {
          ...base,
          exceptions: [
            { scope: 'owner', target: 'bad owner', connectionId: aliceFirst._id.toHexString() },
          ],
        },
        400,
      ],
      [
        {
          ...base,
          exceptions: [
            { scope: 'owner', target: '-acme', connectionId: aliceFirst._id.toHexString() },
          ],
        },
        400,
      ],
      [
        {
          ...base,
          exceptions: [
            { scope: 'repo', target: 'acme', connectionId: aliceFirst._id.toHexString() },
          ],
        },
        400,
      ],
      [
        {
          ...base,
          exceptions: [
            { scope: 'repo', target: 'acme/app/extra', connectionId: aliceFirst._id.toHexString() },
          ],
        },
        400,
      ],
      [
        {
          ...base,
          exceptions: [
            { scope: 'owner', target: 'acme', connectionId: aliceFirst._id.toHexString() },
            { scope: 'owner', target: 'ACME', connectionId: aliceSecond._id.toHexString() },
          ],
        },
        400,
      ],
      [
        {
          ...base,
          defaultConnectionId: new ObjectId().toHexString(),
        },
        400,
        'github_account_rules_unknown_account',
      ],
      [
        {
          ...base,
          exceptions: [
            { scope: 'owner', target: 'acme', connectionId: bobAccount._id.toHexString() },
          ],
        },
        400,
        'github_account_rules_unknown_account',
      ],
      [
        {
          ...base,
          exceptions: [
            { scope: 'owner', target: 'acme', connectionId: aliceLinear._id.toHexString() },
          ],
        },
        400,
        'github_account_rules_unknown_account',
      ],
    ]

    for (const [body, status, code] of cases) {
      const res = await request(alice, body)

      expect(res.status).toBe(status)
      if (code) expect(await res.json()).toMatchObject({ error: { code } })
    }
  })

  test('PUT with a stale revision is a conflict', async () => {
    const body = {
      enabled: true,
      defaultConnectionId: aliceFirst._id.toHexString(),
      exceptions: [],
      revision: 0,
    }

    expect((await request(alice, body)).status).toBe(200)
    const stale = await request(alice, {
      ...body,
      defaultConnectionId: aliceSecond._id.toHexString(),
      revision: 0,
    })

    expect(stale.status).toBe(409)
    expect(await stale.json()).toMatchObject({
      error: { code: 'github_account_rules_conflict' },
    })
  })

  test('a member only reads and writes their own rules', async () => {
    expect(
      (
        await request(alice, {
          enabled: true,
          defaultConnectionId: aliceFirst._id.toHexString(),
          exceptions: [],
          revision: 0,
        })
      ).status,
    ).toBe(200)
    const bobRes = await request(bob)

    expect(await bobRes.json()).toMatchObject({
      rules: { revision: 0, defaultConnectionId: null, exceptions: [] },
    })
    expect(
      (
        await request(bob, {
          enabled: true,
          defaultConnectionId: aliceFirst._id.toHexString(),
          exceptions: [],
          revision: 0,
        })
      ).status,
    ).toBe(400)
  })

  test('the server switch off answers 404 on GET and PUT', async () => {
    process.env.MEXERICA_GITHUB_ACCOUNT_RULES = 'false'

    expect((await request(alice)).status).toBe(404)
    expect(
      (
        await request(alice, {
          enabled: true,
          defaultConnectionId: null,
          exceptions: [],
          revision: 0,
        })
      ).status,
    ).toBe(404)
  })
})
