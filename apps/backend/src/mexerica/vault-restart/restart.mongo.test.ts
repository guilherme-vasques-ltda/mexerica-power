import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'

import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { insertBoxAgentDevice, upsertAgentDevice } from '@/lib/agent/devices/store'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { base32Decode, totpCode } from '@/lib/identity/mfa-codes'
import { confirmTotpSetup, startTotpSetup } from '@/lib/identity/mfa'
import { createUserSession, findLiveSession } from '@/lib/identity/sessions'
import {
  addVaultDevice,
  approveVaultDevice,
  exclusive,
  getVaultItem,
  linkVaultDevice,
  listVaultDevices,
  listVaultItems,
  putVaultItem,
  removeVaultDevice,
} from '@/lib/vault'
import { challengeDevice, proveDevice } from '@/mexerica/vault-approval/proof'
import { createVaultEntryRoutes } from '@/mexerica/vault-entries/routes'
import { getVaultEntry, listVaultEntries, putVaultEntry } from '@/mexerica/vault-entries/store'
import { MEXERICA_TEAM_DATA } from '@/mexerica/team-data/registry'
import { protectBox } from '@/mexerica/vault-readers'
import { vaultRoutes } from '@/routes/vault'

import { archivedOwner, retiredSession } from './generation'
import { CHALLENGES_PER_HOUR, MAX_FAILURES, restarts } from './challenge'
import { mailChallengeCode } from './email-code'
import { answerChallenge, startChallenge } from './identity'
import { SUPPORTED_LANGUAGES } from '@/mexerica/error-copy'

import ERROR_COPY from '@/mexerica/error-copy.json'

import CONTRACT from './client-contract.json'
import { RESTART_COPY_LANGUAGES, confirmedPage, restartMail } from './copy'
import { restartMailer, restartVault, useRestartMailer } from './restart'
import { acceptProvider, takeBrowserToken } from './social-proof'

// Fictional people, devices and sessions in a throwaway database (MEP-539, restart).
const on = !!process.env.TEST_MONGODB_URI

process.env.LINODE_BYOK_ENCRYPTION_KEY ??= 'a'.repeat(64)

const PASSWORD = 'correct horse battery staple'
const HASH = Bun.password.hash(PASSWORD, { algorithm: 'argon2id' })
const mails: { to: string; subject: string; text: string }[] = []
let mailOn = true

useRestartMailer({
  available: () => mailOn,
  send: async (to, message) => {
    mails.push({ to, subject: message.subject, text: message.text })
  },
})

const key = () =>
  generateKeyPairSync('x25519')
    .publicKey.export({ format: 'der', type: 'spki' })
    .subarray(-32)
    .toString('base64')
const B64 = Buffer.from('sealed').toString('base64')

beforeAll(async () => {
  if (on) await connectDb()
})
afterAll(async () => {
  delete process.env.MEXERICA_VAULT_RESTART
  delete process.env.MEXERICA_VAULT_APPROVAL_V2
  delete process.env.MEXERICA_VAULT_HISTORY_SINCE
  if (on) await closeDb()
})
beforeEach(() => {
  process.env.MEXERICA_VAULT_RESTART = 'true'
  process.env.MEXERICA_VAULT_APPROVAL_V2 = 'true'
  // The marks began long ago: an account made by a test is new unless the test says otherwise.
  process.env.MEXERICA_VAULT_HISTORY_SINCE = '2000-01-01T00:00:00Z'
  mailOn = true
  mails.length = 0
})

async function person(over: Record<string, unknown> = {}) {
  const _id = new ObjectId()
  const email = `p${_id.toHexString()}@example.com`

  await db()
    .collection('users')
    .insertOne({
      _id,
      email,
      name: 'Pat',
      username: `p${_id.toHexString()}`,
      avatarURL: '',
      language: 'en-US',
      createdAt: new Date(),
      updatedAt: new Date(),
      passwordHash: await HASH,
      ...over,
    })

  return { userId: _id.toHexString(), email }
}

async function sessionOf(userId: string) {
  const token = await createUserSession(userId)

  return { token, id: (await findLiveSession(token, false))!._id.toString() }
}

/** Laptop enrolled (its session tied), phone pending (its own session), one item and one entry. */
async function vault(over: Record<string, unknown> = {}) {
  const { userId, email } = await person(over)
  const laptopSession = await sessionOf(userId)
  const phoneSession = await sessionOf(userId)
  const newSession = await sessionOf(userId)
  const laptop = await addVaultDevice(userId, 'Laptop', key())
  const phone = await addVaultDevice(userId, 'Phone', key())

  await db()
    .collection('vault_devices')
    .updateOne({ _id: laptop.id as never }, { $set: { sessionId: laptopSession.id } })
  await db()
    .collection('vault_devices')
    .updateOne({ _id: phone.id as never }, { $set: { sessionId: phoneSession.id } })
  const item = await putVaultItem(
    userId,
    'note',
    B64,
    [{ deviceId: laptop.id, wrapped: B64 }],
    null,
  )
  const entryId = randomUUID()
  const entry = await putVaultEntry(userId, entryId, {
    summary: B64,
    body: B64,
    keys: [{ deviceId: laptop.id, wrapped: B64 }],
    revision: null,
  })

  return { userId, email, laptopSession, phoneSession, newSession, laptop, phone, item, entry }
}

async function receiptFor(userId: string, sessionId: string) {
  const { challengeId } = await startChallenge(userId, sessionId, 'password')
  const answered = await answerChallenge(userId, sessionId, challengeId, { password: PASSWORD })

  return answered.receipt!
}

const restart = (userId: string, sessionId: string, receipt: string, endOtherSessions?: boolean) =>
  restartVault(userId, sessionId, {
    receipt,
    name: 'New phone',
    publicKey: key(),
    endOtherSessions,
  })

/** The keys of an answer and the kind of each value, nested: what an app's parser relies on. */
const shape = (value: unknown): unknown =>
  value === null
    ? 'null'
    : Array.isArray(value)
      ? 'array'
      : typeof value === 'object'
        ? Object.fromEntries(
            Object.entries(value as object)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([k, v]) => [k, shape(v)]),
          )
        : typeof value

const liveSessions = async (userId: string) =>
  (await db().collection('user_sessions').find({ userId }).toArray()).map((s) => s._id.toString())

async function sharedBox(v: Awaited<ReturnType<typeof vault>>) {
  const computer = { userId: v.userId, deviceId: randomUUID() }

  await insertBoxAgentDevice(v.userId, {
    deviceId: computer.deviceId,
    label: 'Box',
    platform: 'linux',
    allowLocalExec: true,
    box: { provider: 'instabox', teamId: new ObjectId().toHexString() },
  })
  const box = await addVaultDevice(v.userId, 'Box', key(), computer)

  await approveVaultDevice(v.userId, box.id, { sessionId: v.laptopSession.id })
  const remote = { deviceId: box.id, wrapped: B64 }
  const keys = [{ deviceId: v.laptop.id, wrapped: B64 }, remote]

  await putVaultItem(v.userId, 'note', B64, keys, v.item.updatedAt)
  await putVaultEntry(v.userId, v.entry.id, { summary: B64, body: B64, keys, revision: 1 })

  return { computer, remote, keys }
}

for (const collection of ['vault_items', 'mexerica_vault_entries']) {
  test.skipIf(!on)(
    `a Box-only ${collection} refuses proof and restart without spending a receipt`,
    async () => {
      const v = await vault()
      const { remote, keys, computer } = await sharedBox(v)
      const receipt = await receiptFor(v.userId, v.newSession.id)
      const app = new Hono().route('/vault', vaultRoutes)
      const post = (path: string, body: object) =>
        app.request(path, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${v.newSession.token}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify(body),
        })

      app.onError(errorHandler)
      const userId = v.userId
      const target = db().collection(collection)
      const pending = { deviceId: v.phone.id, wrapped: B64 }

      await target.updateOne({ userId }, { $set: { keys: [remote, pending] } })
      const snapshot = async () =>
        Promise.all(
          [
            'vault_devices',
            'vault_items',
            'mexerica_vault_entries',
            'mexerica_vault_restarts',
            'mexerica_vault_proofs',
          ].map((name) => db().collection(name).find({ userId }).sort({ _id: 1 }).toArray()),
        )
      const before = await snapshot()
      const sessions = await liveSessions(userId)
      const input = { receipt, device: { name: 'Laptop', publicKey: key() } }

      for (const res of [
        await post('/vault/restart/challenge', { method: 'password' }),
        await post('/vault/restart', input),
      ]) {
        expect(res.status).toBe(409)
        const body = (await res.json()) as { error: { code: string; message: string } }

        expect(body.error.code).toBe('vault_restart_box_reader')
        expect(body.error).not.toHaveProperty('details')
        for (const value of [
          userId,
          remote.deviceId,
          computer.deviceId,
          v.entry.id,
          receipt,
          'note',
        ])
          expect(body.error.message.includes(value)).toBeFalse()
      }
      expect(await snapshot()).toEqual(before)
      expect(await liveSessions(userId)).toEqual(sessions)
      expect(
        await db()
          .collection('users')
          .findOne({ _id: new ObjectId(userId) }),
      ).not.toHaveProperty('vaultGeneration')
      expect(mails).toHaveLength(0)
      await expect(protectBox(userId, computer.deviceId)).rejects.toMatchObject({
        code: 'vault_box_in_use',
      })
      await target.updateOne({ userId }, { $set: { keys } })
      const done = await post('/vault/restart', input)

      expect(done.status).toBe(201)
      expect(await done.json()).toMatchObject({ generation: 1 })
      for (const state of ['true', 'false']) {
        process.env.MEXERICA_VAULT_RESTART = state
        await expect(protectBox(userId, computer.deviceId)).rejects.toMatchObject({
          code: 'vault_box_in_use',
        })
        expect(
          await target.countDocuments({
            userId: archivedOwner(userId, 0),
            'keys.deviceId': remote.deviceId,
          }),
        ).toBe(1)
      }
    },
  )
}

test.skipIf(!on)(
  'the same device name with a new key does not prove access to an older generation',
  async () => {
    const v = await vault()
    const { computer, remote } = await sharedBox(v)
    const receipt = await receiptFor(v.userId, v.laptopSession.id)
    const input = { receipt, device: { name: 'Laptop', publicKey: key() } }

    await exclusive(v.userId, async () => {
      await expect(
        restartVault(v.userId, v.laptopSession.id, { receipt, ...input.device }),
      ).rejects.toMatchObject({ code: 'vault_busy' })
    })
    const done = await restartVault(v.userId, v.laptopSession.id, { receipt, ...input.device })

    expect(done.device?.publicKey).not.toBe(v.laptop.publicKey)
    expect(done.device?.id).not.toBe(v.laptop.id)
    await expect(getVaultItem(v.userId, 'note')).rejects.toMatchObject({ code: 'not_found' })
    await expect(protectBox(v.userId, computer.deviceId)).rejects.toMatchObject({
      code: 'vault_box_in_use',
    })
    expect(
      await db()
        .collection('vault_items')
        .countDocuments({ vaultOwner: v.userId, 'keys.deviceId': remote.deviceId }),
    ).toBe(1)
  },
)

test.skipIf(!on)(
  'a fresh password proof starts a new, empty Vault; the old one stays, unread and whole',
  async () => {
    const v = await vault()
    const receipt = await receiptFor(v.userId, v.newSession.id)
    const done = await restart(v.userId, v.newSession.id, receipt)

    expect(done.generation).toBe(1)
    expect(done.device).toMatchObject({ name: 'New phone', state: 'enrolled' })
    expect((await listVaultDevices(v.userId)).map((d) => d.id)).toEqual([done.device!.id])
    expect(await listVaultItems(v.userId)).toEqual([])
    expect(await listVaultEntries(v.userId)).toEqual([])
    await expect(getVaultItem(v.userId, 'note')).rejects.toMatchObject({ code: 'not_found' })
    await expect(getVaultEntry(v.userId, v.entry.id)).rejects.toMatchObject({ code: 'not_found' })
    const owner = archivedOwner(v.userId, 0)

    expect(
      await db().collection('vault_items').countDocuments({ userId: owner, vaultOwner: v.userId }),
    ).toBe(1)
    expect(await db().collection('mexerica_vault_entries').countDocuments({ userId: owner })).toBe(
      1,
    )
    expect(
      (await db().collection('vault_devices').find({ vaultOwner: v.userId }).toArray()).map((d) => [
        d.state,
        d.retiredFrom,
      ]),
    ).toEqual([
      ['retired', 'enrolled'],
      ['retired', 'pending'],
    ])
    expect(await liveSessions(v.userId)).toEqual([v.newSession.id])
    const record = await restarts().findOne({ kind: 'restart', userId: v.userId })

    expect(record).toMatchObject({ generation: 1, deviceId: done.device!.id, retiredDevices: 2 })
    expect(JSON.stringify(record)).not.toContain(receipt)
    expect(mails.map((m) => [m.to, m.subject])).toEqual([
      [v.email, 'Your Mexerica Vault was started again'],
    ])
    expect(mails[0]!.text).toContain('New phone')
    expect(mails[0]!.text).not.toMatch(/\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/)
  },
)

test.skipIf(!on)(
  'restart checks managed Boxes, combinations of Boxes, and retired computers',
  async () => {
    const v = await vault()
    const { remote } = await sharedBox(v)
    const { userId } = v
    const computer = { userId, deviceId: randomUUID() }
    const other = await addVaultDevice(userId, 'Managed', key(), computer)

    await insertBoxAgentDevice(userId, {
      deviceId: computer.deviceId,
      label: 'Managed',
      platform: 'linux',
      allowLocalExec: false,
      box: { provider: 'k8s', teamId: new ObjectId().toHexString() },
    })
    await approveVaultDevice(userId, other.id, { sessionId: v.laptopSession.id })
    const receipt = await receiptFor(userId, v.newSession.id)
    const second = { deviceId: other.id, wrapped: B64 }
    const denied = { status: 409, code: 'vault_restart_box_reader' }
    const check = async () => {
      await expect(startChallenge(userId, v.newSession.id, 'password')).rejects.toMatchObject(
        denied,
      )
      await expect(restart(userId, v.newSession.id, receipt)).rejects.toMatchObject(denied)
    }

    for (const keys of [[second], [remote, second]]) {
      await db().collection('vault_items').updateOne({ userId }, { $set: { keys } })
      await check()
    }
    await db().collection('agent_devices').deleteOne(computer)
    await db()
      .collection('agent_devices_forgotten')
      .insertOne({ ...computer, vaultRetired: true })
    await check()
    expect(mails).toHaveLength(0)
    await db()
      .collection('vault_items')
      .updateOne({ userId }, { $set: { keys: [remote, { deviceId: v.laptop.id, wrapped: B64 }] } })
    expect((await restart(userId, v.newSession.id, receipt)).generation).toBe(1)
  },
)

test.skipIf(!on)('only a current dependency on a Box blocks starting again', async () => {
  const v = await vault()
  const { computer, remote } = await sharedBox(v)
  const items = db().collection('vault_items')
  const userId = v.userId

  await items.updateOne({ userId }, { $set: { keys: [remote] } })
  process.env.MEXERICA_VAULT_RESTART = 'false'
  await expect(startChallenge(userId, v.newSession.id, 'password')).rejects.toMatchObject({
    status: 404,
  })
  process.env.MEXERICA_VAULT_RESTART = 'true'
  await expect(startChallenge(userId, v.newSession.id, 'password')).rejects.toMatchObject({
    code: 'vault_restart_box_reader',
  })
  await db()
    .collection('agent_devices')
    .updateOne(computer, { $unset: { box: '' } })
  const proof = await receiptFor(userId, v.newSession.id)

  expect((await restart(userId, v.newSession.id, proof)).generation).toBe(1)
})

test.skipIf(!on)('no receipt, a used, expired or other session’s receipt is refused', async () => {
  const v = await vault()

  await expect(restart(v.userId, v.newSession.id, 'A'.repeat(43))).rejects.toMatchObject({
    code: 'vault_restart_proof_invalid',
  })
  const other = await receiptFor(v.userId, v.laptopSession.id)

  await expect(restart(v.userId, v.newSession.id, other)).rejects.toMatchObject({
    code: 'vault_restart_proof_invalid',
  })
  const expired = await receiptFor(v.userId, v.newSession.id)

  await restarts().updateMany(
    { userId: v.userId, kind: 'challenge' },
    { $set: { receiptExpiresAt: new Date(Date.now() - 1) } },
  )
  await expect(restart(v.userId, v.newSession.id, expired)).rejects.toMatchObject({
    code: 'vault_restart_proof_invalid',
  })
  expect(await listVaultDevices(v.userId)).toHaveLength(2)
})

test.skipIf(!on)(
  'a receipt is good once, and a second restart within 24 hours is refused',
  async () => {
    const v = await vault()
    const receipt = await receiptFor(v.userId, v.newSession.id)

    await restart(v.userId, v.newSession.id, receipt)
    await expect(restart(v.userId, v.newSession.id, receipt)).rejects.toMatchObject({
      code: 'vault_restart_proof_invalid',
    })
    await expect(startChallenge(v.userId, v.newSession.id, 'password')).rejects.toMatchObject({
      code: 'vault_restart_limit',
    })
    await db()
      .collection('users')
      .updateOne(
        { _id: new ObjectId(v.userId) },
        { $set: { vaultRestartedAt: new Date(Date.now() - 25 * 3600_000) } },
      )
    const again = await restart(
      v.userId,
      v.newSession.id,
      await receiptFor(v.userId, v.newSession.id),
    )

    expect(again.generation).toBe(2)
    expect(
      await db()
        .collection('vault_devices')
        .countDocuments({ userId: archivedOwner(v.userId, 1) }),
    ).toBe(1)
  },
)

test.skipIf(!on)(
  'a wrong password counts, ends the challenge, and the sign-in lockout applies',
  async () => {
    const v = await vault()
    const { challengeId } = await startChallenge(v.userId, v.newSession.id, 'password')

    for (let i = 0; i < MAX_FAILURES; i++)
      await expect(
        answerChallenge(v.userId, v.newSession.id, challengeId, {
          password: 'wrong password here',
        }),
      ).rejects.toMatchObject({ code: 'invalid_credentials' })
    await expect(
      answerChallenge(v.userId, v.newSession.id, challengeId, { password: PASSWORD }),
    ).rejects.toMatchObject({ code: 'vault_restart_challenge_invalid' })
    // Past the login's own limit, the right password is refused too.
    const bucket = Math.floor(Date.now() / (15 * 60 * 1000))
    const lock = new Bun.CryptoHasher('sha256').update(`${v.email}:${String(bucket)}`).digest('hex')

    await db()
      .collection('password_login_attempts')
      .updateOne(
        { _id: lock as never },
        { $set: { count: 10, expiresAt: new Date(Date.now() + 3600_000) } },
        { upsert: true },
      )
    const next = await startChallenge(v.userId, v.newSession.id, 'password')

    await expect(
      answerChallenge(v.userId, v.newSession.id, next.challengeId, { password: PASSWORD }),
    ).rejects.toMatchObject({ code: 'login_rate_limited' })
  },
)

test.skipIf(!on)('few challenges per hour', async () => {
  const v = await vault()

  for (let i = 0; i < CHALLENGES_PER_HOUR; i++)
    await startChallenge(v.userId, v.newSession.id, 'password')
  await expect(startChallenge(v.userId, v.newSession.id, 'password')).rejects.toMatchObject({
    code: 'vault_restart_attempts',
  })
})

test.skipIf(!on)('with two-factor on, its code is asked after the password', async () => {
  const v = await vault()
  const setup = await startTotpSetup(v.userId)
  const { recoveryCodes } = await confirmTotpSetup(
    v.userId,
    totpCode(base32Decode(setup.secret), Math.floor(Date.now() / 30_000)),
  )
  const { challengeId, steps } = await startChallenge(v.userId, v.newSession.id, 'password')

  expect(steps).toEqual(['password', 'mfa'])
  expect(
    await answerChallenge(v.userId, v.newSession.id, challengeId, { password: PASSWORD }),
  ).toEqual({ steps: ['mfa'] })
  await expect(
    answerChallenge(v.userId, v.newSession.id, challengeId, { mfaCode: '000000' }),
  ).rejects.toMatchObject({ code: 'invalid_mfa_code' })
  const done = await answerChallenge(v.userId, v.newSession.id, challengeId, {
    mfaCode: recoveryCodes[0],
  })

  expect(done.receipt).toBeString()
})

/** As the browser leg does: spends the one-time link, then the provider answers. */
async function social(
  userId: string,
  sessionId: string,
  provider: 'google' | 'apple' | 'oidc',
  claims: Record<string, unknown>,
) {
  const started = await startChallenge(userId, sessionId, provider)
  const token = new URL(started.browserUrl!).searchParams.get('t')!
  const taken = await takeBrowserToken(token)

  await expect(takeBrowserToken(token)).rejects.toMatchObject({
    code: 'vault_restart_challenge_invalid',
  })
  await acceptProvider(taken.challengeId, provider, { sub: 'x', ...claims } as never)

  return started.challengeId
}

const now = () => Math.floor(Date.now() / 1000)

test.skipIf(!on)(
  'Google signing in again after the challenge, as the linked identity, is enough',
  async () => {
    const v = await vault({ googleID: 'g-1' })
    const challengeId = await social(v.userId, v.newSession.id, 'google', {
      sub: 'g-1',
      auth_time: now(),
    })
    const done = await answerChallenge(v.userId, v.newSession.id, challengeId, {})

    expect(done.receipt).toBeString()
  },
)

test.skipIf(!on)(
  'another identity, or a sign-in from before the challenge, is refused',
  async () => {
    const v = await vault({ googleID: 'g-1', oidcID: 'o-1' })

    await expect(
      social(v.userId, v.newSession.id, 'google', { sub: 'g-2', auth_time: now() }),
    ).rejects.toMatchObject({ code: 'vault_restart_identity' })
    await expect(
      social(v.userId, v.newSession.id, 'oidc', { sub: 'o-1', auth_time: now() - 600 }),
    ).rejects.toMatchObject({ code: 'vault_restart_not_fresh' })
  },
)

test.skipIf(!on)(
  'a provider that does not say when, and Apple always, take a mailed code too',
  async () => {
    const v = await vault({ oidcID: 'o-1', appleID: 'a-1' })

    for (const [provider, claims] of [
      ['oidc', { sub: 'o-1' }],
      ['apple', { sub: 'a-1', auth_time: now() }],
    ] as const) {
      mails.length = 0
      const challengeId = await social(v.userId, v.newSession.id, provider, claims)

      expect(await answerChallenge(v.userId, v.newSession.id, challengeId, {})).toEqual({
        steps: ['email_code'],
      })
      await mailChallengeCode(v.userId, v.newSession.id, challengeId, restartMailer())
      await expect(
        mailChallengeCode(v.userId, v.newSession.id, challengeId, restartMailer()),
      ).rejects.toMatchObject({ code: 'vault_restart_code_sent' })
      const code = /\b\d{6}\b/.exec(mails[0]!.text)![0]

      await expect(
        answerChallenge(v.userId, v.newSession.id, challengeId, {
          emailCode: code === '000000' ? '111111' : '000000',
        }),
      ).rejects.toMatchObject({ code: 'vault_restart_identity' })
      expect(
        (await answerChallenge(v.userId, v.newSession.id, challengeId, { emailCode: code }))
          .receipt,
      ).toBeString()
    }
  },
)

test.skipIf(!on)('with no way to mail the code, and no second factor, it is refused', async () => {
  const v = await vault({ appleID: 'a-1' })
  const challengeId = await social(v.userId, v.newSession.id, 'apple', { sub: 'a-1' })

  mailOn = false
  await expect(
    mailChallengeCode(v.userId, v.newSession.id, challengeId, restartMailer()),
  ).rejects.toMatchObject({ code: 'vault_restart_email_unavailable' })
  expect(
    (await answerChallenge(v.userId, v.newSession.id, challengeId, {})).receipt,
  ).toBeUndefined()
})

test.skipIf(!on)(
  'a device that comes later waits, and only the new device approves it',
  async () => {
    const v = await vault()
    const done = await restart(
      v.userId,
      v.newSession.id,
      await receiptFor(v.userId, v.newSession.id),
    )
    const later = await sessionOf(v.userId)
    const tablet = await addVaultDevice(v.userId, 'Tablet', key())

    expect(tablet.state).toBe('pending')
    await expect(
      approveVaultDevice(v.userId, tablet.id, { sessionId: later.id }),
    ).rejects.toMatchObject({ code: 'vault_approver_required' })
    expect(
      (await approveVaultDevice(v.userId, tablet.id, { sessionId: v.newSession.id })).state,
    ).toBe('enrolled')
    expect(done.device!.state).toBe('enrolled')
  },
)

test.skipIf(!on)(
  'the first-device rule never applies to a Vault that was started again',
  async () => {
    process.env.MEXERICA_VAULT_APPROVAL_V2 = 'false'
    const { userId } = await person({ vaultGeneration: 1 })

    expect((await addVaultDevice(userId, 'Any', key())).state).toBe('pending')
    process.env.MEXERICA_VAULT_APPROVAL_V2 = 'true'
    const other = await person({ vaultGeneration: 1 })

    expect((await addVaultDevice(other.userId, 'Any', key())).state).toBe('pending')
    process.env.MEXERICA_VAULT_APPROVAL_V2 = 'false'
    const v = await vault()
    const done = await restart(
      v.userId,
      v.newSession.id,
      await receiptFor(v.userId, v.newSession.id),
    )

    await removeVaultDevice(v.userId, done.device!.id)
    expect((await addVaultDevice(v.userId, 'Next', key())).state).toBe('pending')
  },
)

test.skipIf(!on)(
  'a retired device’s session writes nothing; an untied old app lands in the new Vault or is refused',
  async () => {
    const v = await vault()
    const done = await restart(
      v.userId,
      v.newSession.id,
      await receiptFor(v.userId, v.newSession.id),
      false,
    )

    expect(await retiredSession(v.userId, v.laptopSession.id)).toBe(true)
    expect(await retiredSession(v.userId, v.newSession.id)).toBe(false)
    // Its tied session ended, so a new one answers for the HTTP check: tie it back as if ending failed.
    const stale = await sessionOf(v.userId)

    await db()
      .collection('vault_devices')
      .updateOne({ _id: v.laptop.id as never }, { $set: { sessionId: stale.id } })
    const app = new Hono()
      .route('/vault', vaultRoutes)
      .route(
        '/mexerica-vault',
        createVaultEntryRoutes({ settings: () => ({ enabled: true }) as never }),
      )

    app.onError(errorHandler)
    const call = (token: string, method: string, path: string, body?: unknown) =>
      app.request(path, {
        method,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      })
    const put = {
      ciphertext: B64,
      keys: [{ deviceId: v.laptop.id, wrapped: B64 }],
      updatedAt: null,
    }

    for (const [method, path, body] of [
      ['PUT', '/vault/items/note', put],
      ['POST', '/vault/devices', { name: 'Laptop', publicKey: key() }],
      ['DELETE', `/vault/devices/${done.device!.id}`],
      [
        'PUT',
        `/mexerica-vault/entries/${randomUUID()}`,
        { summary: B64, body: B64, keys: put.keys, revision: null },
      ],
    ] as const) {
      const res = await call(stale.token, method, path, body)

      expect([
        path,
        res.status,
        (await res.json()) as { error?: { code?: string }; code?: string },
      ]).toMatchObject([path, 403, {}])
    }
    expect((await call(stale.token, 'GET', '/vault/items')).status).toBe(200)
    // An old app with no tie: its wraps name the old devices, so the write is refused …
    const untied = await sessionOf(v.userId)

    expect((await call(untied.token, 'PUT', '/vault/items/note', put)).status).toBe(409)
    expect(
      (
        await call(untied.token, 'PUT', '/vault/items/note', {
          ...put,
          updatedAt: v.item.updatedAt,
        })
      ).status,
    ).toBe(409)
    await expect(
      putVaultEntry(v.userId, v.entry.id, { summary: B64, body: B64, keys: put.keys, revision: 1 }),
    ).rejects.toMatchObject({ code: 'vault_devices_changed' })
    // … and a write for the new device lands in the new Vault, never the old one.
    const fresh = { ...put, keys: [{ deviceId: done.device!.id, wrapped: B64 }] }

    expect((await call(untied.token, 'PUT', '/vault/items/note', fresh)).status).toBe(200)
    expect(
      (
        await db().collection('vault_items').find({ name: 'note', vaultOwner: v.userId }).toArray()
      ).map((i) => i.keys[0].deviceId),
    ).toEqual([v.laptop.id])
    expect((await getVaultItem(v.userId, 'note')).keys[0]!.deviceId).toBe(done.device!.id)
  },
)

test.skipIf(!on)('a device proof challenge from the earlier generation is void', async () => {
  const v = await vault()
  const challenge = await challengeDevice(v.userId, v.laptopSession.id, v.laptop.id)

  await restart(v.userId, v.newSession.id, await receiptFor(v.userId, v.newSession.id))
  expect(await db().collection('mexerica_vault_proofs').countDocuments({ userId: v.userId })).toBe(
    0,
  )
  await expect(
    proveDevice(v.userId, v.laptopSession.id, challenge.challengeId, 'A'.repeat(43) + '='),
  ).rejects.toMatchObject({ code: 'vault_proof_failed' })
  await expect(challengeDevice(v.userId, v.newSession.id, v.laptop.id)).rejects.toMatchObject({
    code: 'not_found',
  })
})

test.skipIf(!on)(
  'a failure midway undoes everything: no empty Vault, the receipt still good',
  async () => {
    const v = await vault()
    const receipt = await receiptFor(v.userId, v.newSession.id)

    await expect(
      restartVault(
        v.userId,
        v.newSession.id,
        { receipt, name: 'New', publicKey: key() },
        {
          beforeEnroll: async () => {
            throw new Error('enrollment failed')
          },
        },
      ),
    ).rejects.toThrow('enrollment failed')
    expect(
      (await listVaultDevices(v.userId)).map((d) => d.state).sort((a, b) => a.localeCompare(b)),
    ).toEqual(['enrolled', 'pending'])
    expect(await listVaultItems(v.userId)).toHaveLength(1)
    expect(
      await db()
        .collection('users')
        .findOne({ _id: new ObjectId(v.userId) }),
    ).not.toHaveProperty('vaultGeneration')
    expect(await liveSessions(v.userId)).toHaveLength(3)
    expect((await restart(v.userId, v.newSession.id, receipt)).generation).toBe(1)
  },
)

test.skipIf(!on)('two restarts at once: one wins', async () => {
  const v = await vault()
  const [a, b] = [
    await receiptFor(v.userId, v.newSession.id),
    await receiptFor(v.userId, v.newSession.id),
  ]
  const results = await Promise.allSettled([
    restart(v.userId, v.newSession.id, a),
    restart(v.userId, v.newSession.id, b),
  ])

  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  expect(await db().collection('vault_devices').countDocuments({ userId: v.userId })).toBe(1)
  expect(await restarts().countDocuments({ kind: 'restart', userId: v.userId })).toBe(1)
})

test.skipIf(!on)(
  'unticked, only the retired devices’ sessions end; never the one that restarted',
  async () => {
    const v = await vault()
    const bystander = await sessionOf(v.userId)

    await restart(v.userId, v.newSession.id, await receiptFor(v.userId, v.newSession.id), false)
    const byId = (a: string, b: string) => a.localeCompare(b)

    expect((await liveSessions(v.userId)).sort(byId)).toEqual(
      [v.newSession.id, bystander.id].sort(byId),
    )
  },
)

test.skipIf(!on)(
  'deleting the account erases every generation and the restart records',
  async () => {
    const v = await vault()

    await restart(v.userId, v.newSession.id, await receiptFor(v.userId, v.newSession.id))
    const entry = MEXERICA_TEAM_DATA.find((one) => one.collection === 'mexerica_vault_restarts')!

    await entry.eraseAccount!(v.userId)
    for (const name of ['vault_devices', 'vault_items', 'mexerica_vault_entries'])
      expect(await db().collection(name).countDocuments({ vaultOwner: v.userId })).toBe(0)
    expect(await restarts().countDocuments({ userId: v.userId })).toBe(0)
  },
)

test.skipIf(!on)(
  'switched off: nothing answers, nothing is announced, the first device is trusted as today',
  async () => {
    process.env.MEXERICA_VAULT_RESTART = 'false'
    const { userId } = await person()
    const s = await sessionOf(userId)
    const app = new Hono()
      .route('/vault', vaultRoutes)
      .route(
        '/mexerica-vault',
        createVaultEntryRoutes({ settings: () => ({ enabled: false }) as never }),
      )

    app.onError(errorHandler)
    const call = (method: string, path: string, body?: unknown) =>
      app.request(path, {
        method,
        headers: { authorization: `Bearer ${s.token}`, 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      })

    expect(await (await call('GET', '/mexerica-vault/capabilities')).json()).not.toHaveProperty(
      'vaultRestart',
    )
    for (const [method, path, body] of [
      ['GET', '/vault/restart/notice'],
      ['POST', '/vault/restart/challenge', { method: 'password' }],
      [
        'POST',
        '/vault/restart/challenge/answer',
        { challengeId: randomUUID(), password: PASSWORD },
      ],
      ['POST', '/vault/restart/challenge/email-code', { challengeId: randomUUID() }],
      [
        'POST',
        '/vault/restart',
        { receipt: 'A'.repeat(43), device: { name: 'X', publicKey: key() } },
      ],
    ] as const)
      expect((await call(method, path, body)).status).toBe(404)
    expect((await addVaultDevice(userId, 'First', key())).state).toBe('enrolled')
    process.env.MEXERICA_VAULT_RESTART = 'true'
    expect(await (await call('GET', '/mexerica-vault/capabilities')).json()).toMatchObject({
      vaultRestart: 1,
    })
  },
)

test.skipIf(!on)('over HTTP: challenge, answer, restart, notice', async () => {
  const v = await vault()
  const app = new Hono().route('/vault', vaultRoutes)

  app.onError(errorHandler)
  const call = async (token: string, method: string, path: string, body?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })

    return { status: res.status, body: (await res.json()) as Record<string, unknown> }
  }
  const t = v.newSession.token
  const started = await call(t, 'POST', '/vault/restart/challenge', { method: 'password' })

  expect(started).toMatchObject({ status: 201, body: { steps: ['password'] } })
  const answered = await call(t, 'POST', '/vault/restart/challenge/answer', {
    challengeId: started.body.challengeId,
    password: PASSWORD,
  })
  const done = await call(t, 'POST', '/vault/restart', {
    receipt: answered.body.receipt,
    device: { name: 'New', publicKey: key() },
  })

  expect(done).toMatchObject({ status: 201, body: { generation: 1 } })
  const notice = await call(t, 'GET', '/vault/restart/notice')

  expect(notice).toMatchObject({ status: 200, body: { generation: 1, retiredHere: false } })
  // Every app reads the shapes in client-contract.json: the real answers keep to them.
  expect(shape(started.body)).toEqual(shape(CONTRACT.examples.challengePassword))
  expect(shape(answered.body)).toEqual(shape(CONTRACT.examples.answerDone))
  expect(shape(done.body)).toEqual(shape(CONTRACT.examples.restart))
  expect(shape(notice.body)).toEqual(shape(CONTRACT.examples.notice))
  // A retired device's sign-in ends with the restart; one whose ending failed is told instead.
  const left = await sessionOf(v.userId)

  await db()
    .collection('vault_devices')
    .updateOne({ _id: v.laptop.id as never }, { $set: { sessionId: left.id } })
  const retired = await call(left.token, 'GET', '/vault/restart/notice')

  expect(shape(retired.body)).toEqual(shape(CONTRACT.examples.noticeRetired))
  expect(retired.body.retiredHere).toBe(true)
  const write = await call(left.token, 'POST', '/vault/devices', {
    name: 'Old',
    publicKey: key(),
  })

  expect(CONTRACT.errors).toContain((write.body.error as { code: string }).code)
  const other = await person({ googleID: 'fictional-sub' })
  const otherToken = (await sessionOf(other.userId)).token
  const social = await call(otherToken, 'POST', '/vault/restart/challenge', { method: 'google' })

  expect(shape(social.body)).toEqual(shape(CONTRACT.examples.challengeSocial))
  expect(shape((await call(otherToken, 'GET', '/vault/restart/notice')).body)).toEqual(
    shape(CONTRACT.examples.noticeNever),
  )
})

test('the contract names every code the restart answers with, each in every language', () => {
  const thrown = new Set<string>()

  for (const file of [
    'challenge.ts',
    'identity.ts',
    'email-code.ts',
    'restart.ts',
    'social-proof.ts',
    'generation.ts',
  ])
    for (const [, code] of readFileSync(new URL(file, import.meta.url), 'utf8').matchAll(
      /'(vault_restart_[a-z_]+|vault_restarted)'/g,
    ))
      if (code) thrown.add(code)
  for (const code of thrown) expect(CONTRACT.errors).toContain(code)
  for (const code of CONTRACT.errors) expect(Object.keys(ERROR_COPY.codes)).toContain(code)
  expect(CONTRACT.methods).toEqual(['password', 'google', 'apple', 'oidc'])
})

const used = async (userId: string) =>
  (
    await db()
      .collection('users')
      .findOne({ _id: new ObjectId(userId) })
  )?.vaultUsedAt

test.skipIf(!on)(
  'a new account trusts its first device; a removal marks it used for good',
  async () => {
    const { userId } = await person()
    const first = await addVaultDevice(userId, 'First', key())

    expect(first.state).toBe('enrolled')
    expect(await used(userId)).toBeUndefined()
    process.env.MEXERICA_VAULT_APPROVAL_V2 = 'false'
    await removeVaultDevice(userId, first.id)
    expect(await used(userId)).toBeInstanceOf(Date)
  },
)

test.skipIf(!on)(
  'an emptied account is not new: its device was removed, or its Box was',
  async () => {
    const removed = await person()
    const phone = await addVaultDevice(removed.userId, 'Phone', key())

    process.env.MEXERICA_VAULT_APPROVAL_V2 = 'false'
    await removeVaultDevice(removed.userId, phone.id)
    process.env.MEXERICA_VAULT_APPROVAL_V2 = 'true'
    expect(await listVaultDevices(removed.userId)).toEqual([])
    expect((await addVaultDevice(removed.userId, 'Again', key())).state).toBe('pending')

    const boxed = await person()
    const first = await addVaultDevice(boxed.userId, 'Phone', key())
    const box = await addVaultDevice(boxed.userId, 'Box', key(), {
      userId: boxed.userId,
      deviceId: randomUUID(),
    })

    process.env.MEXERICA_VAULT_APPROVAL_V2 = 'false'
    await removeVaultDevice(boxed.userId, first.id)
    await removeVaultDevice(boxed.userId, box.id)
    process.env.MEXERICA_VAULT_APPROVAL_V2 = 'true'
    expect((await addVaultDevice(boxed.userId, 'Again', key())).state).toBe('pending')
  },
)

test.skipIf(!on)('an account with data, or with any device row, is not new', async () => {
  const withData = await person()

  await db()
    .collection('vault_items')
    .insertOne({
      _id: randomUUID() as never,
      userId: withData.userId,
      name: 'left-behind',
      ciphertext: B64,
      keys: [{ deviceId: randomUUID(), wrapped: B64 }],
      createdAt: new Date(),
      updatedAt: new Date(),
    })
  expect((await addVaultDevice(withData.userId, 'New', key())).state).toBe('pending')
  const older = await person()

  await db()
    .collection('vault_devices')
    .insertOne({
      _id: randomUUID() as never,
      userId: older.userId,
      name: 'Old',
      publicKey: key(),
      state: 'pending',
      createdAt: new Date(),
    })
  expect((await addVaultDevice(older.userId, 'New', key())).state).toBe('pending')
})

test.skipIf(!on)(
  'an account from before the marks, with no trace, sets up its first device only with a fresh confirmation',
  async () => {
    process.env.MEXERICA_VAULT_HISTORY_SINCE = '2026-06-01T00:00:00Z'
    const older = await person({ createdAt: new Date('2026-01-01T00:00:00Z'), language: 'pt-BR' })
    const newer = await person({ createdAt: new Date('2026-07-01T00:00:00Z') })

    expect((await addVaultDevice(newer.userId, 'Phone', key())).state).toBe('enrolled')
    // No trust by absence: the device waits, and nothing claims the account lost anything.
    expect((await addVaultDevice(older.userId, 'Phone', key())).state).toBe('pending')
    // Without the date, any account with no trace counts as older.
    delete process.env.MEXERICA_VAULT_HISTORY_SINCE
    const undated = await person()

    expect((await addVaultDevice(undated.userId, 'Phone', key())).state).toBe('pending')
    // The fresh confirmation of the restart's own flow sets it up, and the mail says so plainly.
    const session = await sessionOf(older.userId)
    const done = await restartVault(older.userId, session.id, {
      receipt: await receiptFor(older.userId, session.id),
      name: 'Phone',
      publicKey: key(),
    })

    expect(done.generation).toBe(1)
    expect(done.device?.state).toBe('enrolled')
    const mail = mails.find((m) => m.to === older.email)

    expect(mail?.subject).toContain('foi criado')
    expect(mail?.text).not.toContain('não voltam')
  },
)

// The first device and its first computer link, in each way the switches can be set (R1): approval
// alone never holds anyone without the restart's way back, and with both on nobody is trusted on
// absence.
const MODES = [
  { name: 'both off', approval: 'false', restart: 'false', on: false },
  { name: 'approval alone', approval: 'true', restart: 'false', on: false },
  { name: 'restart alone', approval: 'false', restart: 'true', on: false },
  { name: 'both on', approval: 'true', restart: 'true', on: true },
]

for (const mode of MODES)
  test.skipIf(!on)(`first device and first link, ${mode.name}`, async () => {
    process.env.MEXERICA_VAULT_APPROVAL_V2 = mode.approval
    process.env.MEXERICA_VAULT_RESTART = mode.restart
    process.env.MEXERICA_VAULT_HISTORY_SINCE = '2026-06-01T00:00:00Z'
    const expected = mode.on ? 'pending' : 'enrolled'
    const first = async (userId: string) => (await addVaultDevice(userId, 'Phone', key())).state

    // A new account trusts its first device, which Desktop then links to its own computer.
    const fresh = await person({ createdAt: new Date('2026-07-01T00:00:00Z') })
    const phone = await addVaultDevice(fresh.userId, 'Phone', key())
    const computer = randomUUID()

    expect(phone.state).toBe('enrolled')
    await upsertAgentDevice(fresh.userId, {
      deviceId: computer,
      label: 'Mac',
      platform: 'darwin',
      allowLocalExec: false,
    })
    await linkVaultDevice(fresh.userId, phone.id, computer)
    expect((await listVaultDevices(fresh.userId))[0]).toMatchObject({
      id: phone.id,
      computer: false,
    })
    // An account from before the marks, with no trace.
    const older = await person({ createdAt: new Date('2026-01-01T00:00:00Z') })

    expect(await first(older.userId)).toBe(expected)
    // An account that had a Vault and emptied it.
    const emptied = await person({ createdAt: new Date('2026-07-01T00:00:00Z') })
    const gone = await addVaultDevice(emptied.userId, 'Old', key())
    const saved = process.env.MEXERICA_VAULT_APPROVAL_V2

    process.env.MEXERICA_VAULT_APPROVAL_V2 = 'false'
    await removeVaultDevice(emptied.userId, gone.id)
    process.env.MEXERICA_VAULT_APPROVAL_V2 = saved
    expect(await first(emptied.userId)).toBe(expected)
    // With no date for the marks, any account with no trace counts as older.
    delete process.env.MEXERICA_VAULT_HISTORY_SINCE
    const undated = await person()

    expect(await first(undated.userId)).toBe(expected)
    if (!mode.on) return
    // Whoever waits has the restart's fresh confirmation as the way in.
    const session = await sessionOf(older.userId)
    const done = await restartVault(older.userId, session.id, {
      receipt: await receiptFor(older.userId, session.id),
      name: 'Phone',
      publicKey: key(),
    })

    expect(done.device?.state).toBe('enrolled')
  })

test('every shipped language has the restart copy, and the browser page follows the browser', () => {
  expect(RESTART_COPY_LANGUAGES.toSorted((a, b) => a.localeCompare(b))).toEqual(
    SUPPORTED_LANGUAGES.toSorted((a, b) => a.localeCompare(b)),
  )
  expect(confirmedPage('ja-JP,ja;q=0.9').language).toBe('ja')
  expect(confirmedPage('xx').language).toBe('en')
  const lost = restartMail('fr-FR', { brand: 'B', when: 'w', device: 'd', hadVault: true })
  const first = restartMail('fr-FR', { brand: 'B', when: 'w', device: 'd', hadVault: false })

  expect(lost.line).toContain('ne reviennent pas')
  expect(first.line).not.toContain('ne reviennent pas')
})
