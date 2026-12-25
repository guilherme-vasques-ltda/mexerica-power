import {
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
} from 'node:crypto'

import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'
import { createUserSession, findLiveSession } from '@/lib/identity/sessions'
import { addVaultDevice, approveVaultDevice, putVaultItem } from '@/lib/vault'
import { tieAddedDevice } from '@/mexerica/vault-approval/approval'
import { proofAnswer } from '@/mexerica/vault-approval/proof'
import { putVaultEntry } from '@/mexerica/vault-entries/store'
import { eraseVaultRestarts } from '@/mexerica/vault-restart/restart'

import { challengeVaultKey, enrollWithVaultKey } from './enroll'
import { challengeHolder, proveHolder } from './holder'
import { endorseVaultDevice, getVaultPassword, putVaultPassword } from './password'
import { eraseVaultPasswords, passwords, recoveryWraps } from './store'
import { listRecoveryWraps, putRecoveryWraps } from './wraps'

// Fictional people, devices and sessions in a throwaway database (MEP-1017). The seal is random
// bytes: the server never opens it, so what it holds does not matter here.
const on = Boolean(process.env.TEST_MONGODB_URI)
const X25519_SPKI = Buffer.from('302a300506032b656e032100', 'hex')
const b64 = (bytes: number) => randomBytes(bytes).toString('base64')
const KDF = { name: 'argon2id' as const, memoryKiB: 65_536, iterations: 3, parallelism: 1 }

const keyPair = () => {
  const pair = generateKeyPairSync('x25519')

  return {
    privateKey: pair.privateKey,
    publicKey: pair.publicKey
      .export({ format: 'der', type: 'spki' })
      .subarray(-32)
      .toString('base64'),
  }
}
const sessionOf = async (userId: string) => {
  const token = await createUserSession(userId)

  return (await findLiveSession(token, false))!._id.toString()
}

async function account() {
  const _id = new ObjectId()

  await db()
    .collection('users')
    .insertOne({ _id, email: `${_id.toHexString()}@example.com`, createdAt: new Date() })

  return _id.toHexString()
}

async function addDevice(userId: string, name: string, sessionId: string) {
  const device = await addVaultDevice(userId, name, keyPair().publicKey)

  await tieAddedDevice(userId, device.id, sessionId)

  return device
}

/** A Vault with a laptop already in it, a password set from there, and a phone waiting. */
async function vault() {
  const userId = await account()
  const laptopSession = await sessionOf(userId)
  const phoneSession = await sessionOf(userId)
  const laptop = await addDevice(userId, 'Laptop', laptopSession)
  const phone = await addDevice(userId, 'Phone', phoneSession)
  const vaultKey = keyPair()
  const password = await putVaultPassword(userId, laptopSession, {
    kind: 'password',
    kdf: KDF,
    salt: b64(16),
    publicKey: vaultKey.publicKey,
    sealed: b64(60),
    previous: null,
    endorsements: [{ deviceId: laptop.id, mac: b64(32) }],
  })

  return { userId, laptopSession, phoneSession, laptop, phone, vaultKey, password }
}

/** What the phone's app does once the password opened the Vault key: answers with that key. */
function answer(
  vaultKey: { privateKey: ReturnType<typeof keyPair>['privateKey'] },
  at: { userId: string; deviceId: string },
  challenge: { challengeId: string; ephemeral: string; nonce: string },
) {
  const shared = diffieHellman({
    privateKey: vaultKey.privateKey,
    publicKey: createPublicKey({
      key: Buffer.concat([X25519_SPKI, Buffer.from(challenge.ephemeral, 'base64')]),
      format: 'der',
      type: 'spki',
    }),
  })

  return proofAnswer(shared, {
    userId: at.userId,
    deviceId: at.deviceId,
    challengeId: challenge.challengeId,
    nonce: Buffer.from(challenge.nonce, 'base64'),
  }).toString('base64')
}

beforeAll(async () => {
  if (on) await connectDb()
})
afterAll(async () => {
  delete process.env.MEXERICA_VAULT_APPROVAL_V2
  delete process.env.MEXERICA_VAULT_RESTART
  delete process.env.MEXERICA_VAULT_HISTORY_SINCE
  if (on) await closeDb()
})
beforeEach(() => {
  process.env.MEXERICA_VAULT_APPROVAL_V2 = 'true'
  process.env.MEXERICA_VAULT_RESTART = 'true'
  process.env.MEXERICA_VAULT_HISTORY_SINCE = '2000-01-01T00:00:00Z'
})

test.skipIf(!on)('a new device joins with the Vault key alone, and is endorsed', async () => {
  const v = await vault()

  expect(v.phone.state).toBe('pending')
  const asker = { userId: v.userId, key: v.phoneSession }
  const challenge = await challengeVaultKey(asker, v.phone.id)
  const mac = b64(32)
  const { device } = await enrollWithVaultKey(
    asker,
    challenge.challengeId,
    answer(v.vaultKey, { userId: v.userId, deviceId: v.phone.id }, challenge),
    mac,
  )

  expect(device).toMatchObject({ id: v.phone.id, state: 'enrolled' })
  const stored = await getVaultPassword(v.userId)

  expect(stored?.endorsements).toContainEqual({ deviceId: v.phone.id, mac })
  // The challenge is spent: answering it again does nothing.
  await expect(
    enrollWithVaultKey(asker, challenge.challengeId, b64(32), mac),
  ).rejects.toMatchObject({ code: 'vault_password_proof_failed' })
})

test.skipIf(!on)('a wrong key, another session or a changed password never enrolls', async () => {
  const v = await vault()
  const asker = { userId: v.userId, key: v.phoneSession }
  const wrong = await challengeVaultKey(asker, v.phone.id)

  await expect(
    enrollWithVaultKey(
      asker,
      wrong.challengeId,
      answer(keyPair(), { userId: v.userId, deviceId: v.phone.id }, wrong),
      b64(32),
    ),
  ).rejects.toMatchObject({ code: 'vault_password_proof_failed' })
  // Another session of the person cannot enroll the phone it did not add.
  await expect(
    challengeVaultKey({ userId: v.userId, key: v.laptopSession }, v.phone.id),
  ).rejects.toMatchObject({ code: 'vault_password_device_not_yours' })
  // The password changes to a new Vault key between the challenge and the answer.
  const before = await challengeVaultKey(asker, v.phone.id)
  const next = keyPair()

  await putVaultPassword(v.userId, v.laptopSession, {
    kind: 'generated',
    kdf: KDF,
    salt: b64(16),
    publicKey: next.publicKey,
    sealed: b64(60),
    previous: v.password.id,
    endorsements: [{ deviceId: v.laptop.id, mac: b64(32) }],
  })
  await expect(
    enrollWithVaultKey(
      asker,
      before.challengeId,
      answer(v.vaultKey, { userId: v.userId, deviceId: v.phone.id }, before),
      b64(32),
    ),
  ).rejects.toMatchObject({ code: 'vault_password_proof_failed' })
  const device = await db()
    .collection('vault_devices')
    .findOne({ _id: v.phone.id as never })

  expect(device?.state).toBe('pending')
})

test.skipIf(!on)(
  'only a device in the Vault sets the password, from the last one read',
  async () => {
    const v = await vault()
    const write = {
      kind: 'password' as const,
      kdf: KDF,
      salt: b64(16),
      publicKey: v.vaultKey.publicKey,
      sealed: b64(60),
      endorsements: [{ deviceId: v.laptop.id, mac: b64(32) }],
    }

    // The pending phone's session is not tied to a device in the Vault.
    await expect(
      putVaultPassword(v.userId, v.phoneSession, { ...write, previous: v.password.id }),
    ).rejects.toMatchObject({ code: 'vault_password_holder_required' })
    // A writer that read no password, or an older one, is refused.
    await expect(
      putVaultPassword(v.userId, v.laptopSession, { ...write, previous: null }),
    ).rejects.toMatchObject({ code: 'vault_password_changed' })
    // A pending device is never endorsed.
    await expect(
      putVaultPassword(v.userId, v.laptopSession, {
        ...write,
        previous: v.password.id,
        endorsements: [{ deviceId: v.phone.id, mac: b64(32) }],
      }),
    ).rejects.toMatchObject({ code: 'vault_devices_changed' })
    // Sealed again under the same Vault key: endorsements stay.
    const again = await putVaultPassword(v.userId, v.laptopSession, {
      ...write,
      previous: v.password.id,
    })

    expect(again.publicKey).toBe(v.vaultKey.publicKey)
    expect(again.endorsements).toHaveLength(1)
    expect(await passwords().countDocuments({ userId: v.userId })).toBe(1)
  },
)

test.skipIf(!on)(
  'in the default profile, only a session tied to a device in the Vault replaces anything',
  async () => {
    process.env.MEXERICA_VAULT_APPROVAL_V2 = 'false'
    process.env.MEXERICA_VAULT_RESTART = 'false'
    const v = await vault()
    const item = await putVaultItem(
      v.userId,
      'ANTHROPIC_API_KEY',
      b64(60),
      [{ deviceId: v.laptop.id, wrapped: b64(80) }],
      null,
    )
    const wrap = {
      target: 'item' as const,
      ref: 'ANTHROPIC_API_KEY',
      revision: item.updatedAt,
      wrapped: b64(80),
    }

    await putRecoveryWraps(v.userId, v.laptopSession, v.vaultKey.publicKey, [wrap])
    const other = await sessionOf(v.userId)
    const rotation = {
      kind: 'password' as const,
      kdf: KDF,
      salt: b64(16),
      publicKey: keyPair().publicKey,
      sealed: b64(60),
      previous: v.password.id,
      endorsements: [{ deviceId: v.laptop.id, mac: b64(32) }],
    }

    // A signed-in session with no device of its own, or the person's CLI token with no session.
    for (const sessionId of [other, undefined]) {
      await expect(putVaultPassword(v.userId, sessionId, rotation)).rejects.toMatchObject({
        code: 'vault_password_holder_required',
      })
      await expect(
        endorseVaultDevice(v.userId, sessionId, v.vaultKey.publicKey, {
          deviceId: v.laptop.id,
          mac: b64(32),
        }),
      ).rejects.toMatchObject({ code: 'vault_password_holder_required' })
      await expect(
        putRecoveryWraps(v.userId, sessionId, v.vaultKey.publicKey, [wrap]),
      ).rejects.toMatchObject({ code: 'vault_password_holder_required' })
    }
    // The refused rotation left the password and its wraps as they were.
    expect((await getVaultPassword(v.userId))?.id).toBe(v.password.id)
    expect((await listRecoveryWraps(v.userId)).wraps).toHaveLength(1)
  },
)

test.skipIf(!on)(
  'a device in the Vault ties a new session to itself by proving its key',
  async () => {
    process.env.MEXERICA_VAULT_APPROVAL_V2 = 'false'
    process.env.MEXERICA_VAULT_RESTART = 'false'
    const userId = await account()
    const first = await sessionOf(userId)
    const laptopKey = keyPair()
    const laptop = await addVaultDevice(userId, 'Laptop', laptopKey.publicKey)

    await tieAddedDevice(userId, laptop.id, first)
    // Signed in again later: the new session holds nothing until the laptop proves its key.
    const later = await sessionOf(userId)
    const write = {
      kind: 'password' as const,
      kdf: KDF,
      salt: b64(16),
      publicKey: keyPair().publicKey,
      sealed: b64(60),
      previous: null,
      endorsements: [{ deviceId: laptop.id, mac: b64(32) }],
    }

    await expect(putVaultPassword(userId, later, write)).rejects.toMatchObject({
      code: 'vault_password_holder_required',
    })
    const wrong = await challengeHolder(userId, later, laptop.id)

    await expect(
      proveHolder(
        userId,
        later,
        wrong.challengeId,
        answer(keyPair(), { userId, deviceId: laptop.id }, wrong),
      ),
    ).rejects.toMatchObject({ code: 'vault_proof_failed' })
    const challenge = await challengeHolder(userId, later, laptop.id)
    const given = answer(laptopKey, { userId, deviceId: laptop.id }, challenge)

    // A holder answer never enrolls a device.
    await expect(
      enrollWithVaultKey({ userId, key: later }, challenge.challengeId, given, b64(32)),
    ).rejects.toMatchObject({ code: 'vault_password_proof_failed' })
    const again = await challengeHolder(userId, later, laptop.id)

    expect(
      await proveHolder(
        userId,
        later,
        again.challengeId,
        answer(laptopKey, { userId, deviceId: laptop.id }, again),
      ),
    ).toEqual({ deviceId: laptop.id })
    expect((await putVaultPassword(userId, later, write)).publicKey).toBe(write.publicKey)
    // A pending device, or a session-less caller, gets no holder challenge.
    const phone = await addVaultDevice(userId, 'Phone', keyPair().publicKey)

    await expect(challengeHolder(userId, later, phone.id)).rejects.toMatchObject({
      code: 'not_found',
    })
    await expect(challengeHolder(userId, undefined, laptop.id)).rejects.toMatchObject({
      code: 'vault_session_required',
    })
  },
)

test.skipIf(!on)(
  'wraps follow the revision they were read at and the current Vault key',
  async () => {
    const v = await vault()
    const item = await putVaultItem(
      v.userId,
      'OPENAI_API_KEY',
      b64(60),
      [{ deviceId: v.laptop.id, wrapped: b64(80) }],
      null,
    )
    const wrap = { target: 'item' as const, ref: 'OPENAI_API_KEY', wrapped: b64(80) }

    expect(
      await putRecoveryWraps(v.userId, v.laptopSession, v.vaultKey.publicKey, [
        { ...wrap, revision: item.updatedAt },
        { target: 'item', ref: 'GONE', revision: item.updatedAt, wrapped: b64(80) },
      ]),
    ).toEqual({ written: 1, stale: [{ target: 'item', ref: 'GONE' }] })
    await expect(
      putRecoveryWraps(v.userId, v.laptopSession, keyPair().publicKey, [
        { ...wrap, revision: item.updatedAt },
      ]),
    ).rejects.toMatchObject({ code: 'vault_password_changed' })
    // An older app writes the item again: the wrap is kept, and marked stale.
    await putVaultItem(
      v.userId,
      'OPENAI_API_KEY',
      b64(60),
      [{ deviceId: v.laptop.id, wrapped: b64(80) }],
      item.updatedAt,
    )
    const listed = await listRecoveryWraps(v.userId)

    expect(listed.wraps).toEqual([{ ...wrap, revision: item.updatedAt, stale: true }])
    // The item is deleted: its wrap goes at the next listing.
    await db().collection('vault_items').deleteOne({ userId: v.userId, name: 'OPENAI_API_KEY' })
    expect((await listRecoveryWraps(v.userId)).wraps).toEqual([])
    expect(await recoveryWraps().countDocuments({ userId: v.userId })).toBe(0)
  },
)

test.skipIf(!on)('a new Vault key drops the wraps for the old one', async () => {
  const v = await vault()
  const item = await putVaultItem(
    v.userId,
    'GITHUB_TOKEN',
    b64(60),
    [{ deviceId: v.laptop.id, wrapped: b64(80) }],
    null,
  )

  await putRecoveryWraps(v.userId, v.laptopSession, v.vaultKey.publicKey, [
    { target: 'item', ref: 'GITHUB_TOKEN', revision: item.updatedAt, wrapped: b64(80) },
  ])
  await putVaultPassword(v.userId, v.laptopSession, {
    kind: 'password',
    kdf: KDF,
    salt: b64(16),
    publicKey: keyPair().publicKey,
    sealed: b64(60),
    previous: v.password.id,
    endorsements: [{ deviceId: v.laptop.id, mac: b64(32) }],
  })
  expect(await recoveryWraps().countDocuments({ userId: v.userId })).toBe(0)
})

/** A phone that joined `v` with the password and has not read anything yet. */
async function joined(v: Awaited<ReturnType<typeof vault>>) {
  const asker = { userId: v.userId, key: v.phoneSession }
  const challenge = await challengeVaultKey(asker, v.phone.id)

  await enrollWithVaultKey(
    asker,
    challenge.challengeId,
    answer(v.vaultKey, { userId: v.userId, deviceId: v.phone.id }, challenge),
    b64(32),
  )
}

/** Two items and an entry only the laptop reads, wrapped for the Vault key as well. */
async function threeWrapped(v: Awaited<ReturnType<typeof vault>>) {
  const laptop = [{ deviceId: v.laptop.id, wrapped: b64(80) }]
  const entryId = randomUUID()
  const [one, two] = [
    await putVaultItem(v.userId, 'ONE', b64(60), laptop, null),
    await putVaultItem(v.userId, 'TWO', b64(60), laptop, null),
  ]
  const entry = await putVaultEntry(v.userId, entryId, {
    summary: b64(60),
    body: b64(60),
    keys: laptop,
    revision: null,
  })
  const wraps = [
    { target: 'item' as const, ref: 'ONE', revision: one.updatedAt, wrapped: b64(80) },
    { target: 'item' as const, ref: 'TWO', revision: two.updatedAt, wrapped: b64(80) },
    {
      target: 'entry' as const,
      ref: entryId,
      revision: String(entry.revision),
      wrapped: b64(80),
    },
  ]

  await putRecoveryWraps(v.userId, v.laptopSession, v.vaultKey.publicKey, wraps)

  return wraps
}

const byRef = <T extends { ref: string }>(all: T[]) =>
  all.toSorted((a, b) => a.ref.localeCompare(b.ref))

const newKey = (v: Awaited<ReturnType<typeof vault>>, deviceId: string) => ({
  kind: 'password' as const,
  kdf: KDF,
  salt: b64(16),
  publicKey: keyPair().publicKey,
  sealed: b64(60),
  previous: v.password.id,
  endorsements: [{ deviceId, mac: b64(32) }],
})

test.skipIf(!on)(
  'a new Vault key waits while the old one still opens what this device does not',
  async () => {
    const v = await vault()
    const wraps = await threeWrapped(v)

    await joined(v)
    const write = newKey(v, v.phone.id)

    await expect(putVaultPassword(v.userId, v.phoneSession, write)).rejects.toMatchObject({
      status: 409,
      code: 'vault_password_items_left',
    })
    // Nothing moved: the password and every wrap are as they were.
    expect((await getVaultPassword(v.userId))?.id).toBe(v.password.id)
    expect((await listRecoveryWraps(v.userId)).wraps).toHaveLength(3)
    // One left out is enough, and one given at another revision is not that wrap.
    for (const given of [
      wraps.slice(0, 2),
      [...wraps.slice(0, 2), { ...wraps[2]!, revision: '9' }],
    ])
      await expect(
        putVaultPassword(v.userId, v.phoneSession, { ...write, wraps: given }),
      ).rejects.toMatchObject({ code: 'vault_password_items_left' })
    // The same Vault key sealed again never waits.
    const again = await putVaultPassword(v.userId, v.phoneSession, {
      ...write,
      publicKey: v.vaultKey.publicKey,
    })

    expect((await listRecoveryWraps(v.userId)).wraps).toHaveLength(3)
    // The laptop reads all three itself, so an older app there changes the key as before.
    await putVaultPassword(v.userId, v.laptopSession, {
      ...newKey(v, v.laptop.id),
      previous: again.id,
    })
    expect(await recoveryWraps().countDocuments({ userId: v.userId })).toBe(0)
  },
)

test.skipIf(!on)('wraps sent with a new Vault key take the place of the old ones', async () => {
  const v = await vault()
  const wraps = await threeWrapped(v)

  await joined(v)
  // ONE is written again meanwhile: its wrap stays, stale as it was.
  await putVaultItem(
    v.userId,
    'ONE',
    b64(60),
    [{ deviceId: v.laptop.id, wrapped: b64(80) }],
    wraps[0]!.revision,
  )
  const write = {
    ...newKey(v, v.phone.id),
    wraps: [
      ...wraps.map((one) => ({ ...one, wrapped: b64(80) })),
      // Never wrapped for the old key: the server takes no new wrap this way.
      { target: 'item' as const, ref: 'OTHER', revision: wraps[0]!.revision, wrapped: b64(80) },
    ],
  }

  await putVaultPassword(v.userId, v.phoneSession, write)
  const listed = await listRecoveryWraps(v.userId)

  expect(listed.publicKey).toBe(write.publicKey)
  expect(byRef(listed.wraps)).toEqual(
    byRef(write.wraps.slice(0, 3).map((one) => ({ ...one, stale: one.ref === 'ONE' }))),
  )
  expect(await recoveryWraps().countDocuments({ userId: v.userId })).toBe(3)
})

test.skipIf(!on)('a wrap the Vault key does not open never holds a new key back', async () => {
  const v = await vault()
  const [damaged, two, entry] = await threeWrapped(v)

  await joined(v)
  const { wrapped: _wrapped, ...tried } = damaged!
  const write = newKey(v, v.phone.id)

  // Written again since the phone tried it: that one it did not try.
  await expect(
    putVaultPassword(v.userId, v.phoneSession, {
      ...write,
      wraps: [two!, entry!],
      unopened: [{ ...tried, revision: '2020-01-01T00:00:00.000Z' }],
    }),
  ).rejects.toMatchObject({ code: 'vault_password_items_left' })
  await putVaultPassword(v.userId, v.phoneSession, {
    ...write,
    wraps: [two!, entry!],
    unopened: [tried],
  })
  expect(byRef((await listRecoveryWraps(v.userId)).wraps)).toEqual(
    byRef([two!, entry!].map((one) => ({ ...one, stale: false }))),
  )
  // The item itself is untouched: the laptop still reads it.
  expect(
    await db().collection('vault_items').countDocuments({ userId: v.userId, name: 'ONE' }),
  ).toBe(1)
})

test.skipIf(!on)('a Box never joins with the password, and erasure takes everything', async () => {
  const v = await vault()

  await db()
    .collection('vault_devices')
    .updateOne(
      { _id: v.phone.id as never },
      { $set: { computer: { userId: v.userId, deviceId: 'box-1' } } },
    )
  await expect(
    challengeVaultKey({ userId: v.userId, key: v.phoneSession }, v.phone.id),
  ).rejects.toMatchObject({ code: 'vault_password_device_not_yours' })
  await eraseVaultPasswords(v.userId)
  await eraseVaultRestarts(v.userId)
  expect(await getVaultPassword(v.userId)).toBeNull()
  // Approval by another device keeps working beside the password.
  const tabletSession = await sessionOf(v.userId)
  const tablet = await addDevice(v.userId, 'Tablet', tabletSession)

  await expect(
    challengeVaultKey({ userId: v.userId, key: tabletSession }, tablet.id),
  ).rejects.toMatchObject({ code: 'vault_password_not_set' })
  expect(
    (await approveVaultDevice(v.userId, tablet.id, { sessionId: v.laptopSession })).state,
  ).toBe('enrolled')
})
