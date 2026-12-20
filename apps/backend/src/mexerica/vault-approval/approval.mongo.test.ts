import {
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  randomUUID,
} from 'node:crypto'
import { readFileSync } from 'node:fs'

import { ObjectId } from 'mongodb'

import { afterAll, beforeAll, beforeEach, expect, spyOn, test } from 'bun:test'

import { closeDb, connectDb, db } from '@/lib/db'
import * as tunnels from '@/mexerica/session-tunnels'
import * as entries from '@/mexerica/vault-entries/legacy-link'
import { createUserSession, findLiveSession } from '@/lib/identity/sessions'
import {
  addVaultDevice as addDevice,
  approveVaultDevice as approveDevice,
  putVaultItem,
  removeVaultDevice as removeDevice,
} from '@/lib/vault'

import { afterRemoval, tieAddedDevice } from './approval'
import { challengeDevice, proofAnswer, proofs, proveDevice, PROOFS_PER_WINDOW } from './proof'

/** As the routes call them: the caller's session, and the answer of a removal. */
const approveVaultDevice = (userId: string, id: string, sessionId?: string) =>
  approveDevice(userId, id, { sessionId })

async function removeVaultDevice(userId: string, id: string, sessionId?: string) {
  const caller = { sessionId }

  await removeDevice(userId, id, caller)

  return afterRemoval(userId, caller)
}

/** As POST /vault/devices does: add, then tie the calling session. */
async function addVaultDevice(userId: string, name: string, key: string, sessionId?: string) {
  const device = await addDevice(userId, name, key)

  await tieAddedDevice(userId, device.id, sessionId)

  return device
}

// Fictional people, devices and sessions in a throwaway database (MEP-539).
const on = !!process.env.TEST_MONGODB_URI
const X25519_SPKI = Buffer.from('302a300506032b656e032100', 'hex')

const deviceKey = () => {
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
/** What a device's app does: answers the challenge with its own key. */
const answer = (
  key: ReturnType<typeof deviceKey>,
  at: { userId: string; sessionId: string; deviceId: string },
  challenge: { challengeId: string; ephemeral: string; nonce: string },
) => {
  const shared = diffieHellman({
    privateKey: key.privateKey,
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
  if (on) await closeDb()
})
beforeEach(() => {
  process.env.MEXERICA_VAULT_APPROVAL_V2 = 'true'
  process.env.MEXERICA_VAULT_RESTART = 'true'
  // The marks began long ago: an account made by a test is new unless the test says otherwise.
  process.env.MEXERICA_VAULT_HISTORY_SINCE = '2000-01-01T00:00:00Z'
})

/** A person's account, made now (a new account for the first-device rule). */
async function account() {
  const _id = new ObjectId()

  await db()
    .collection('users')
    .insertOne({ _id, email: `${_id.toHexString()}@example.com`, createdAt: new Date() })

  return _id.toHexString()
}

/** A vault with laptop (enrolled, tied to its session) and a pending phone added from its own session. */
async function vault() {
  const userId = await account()
  const laptopSession = await sessionOf(userId)
  const phoneSession = await sessionOf(userId)
  const otherSession = await sessionOf(userId)
  const laptopKey = deviceKey()
  const phoneKey = deviceKey()
  const laptop = await addVaultDevice(userId, 'Laptop', laptopKey.publicKey, laptopSession)
  const phone = await addVaultDevice(userId, 'Phone', phoneKey.publicKey, phoneSession)

  return { userId, laptopSession, phoneSession, otherSession, laptop, phone, laptopKey, phoneKey }
}

const sessionsLeft = async (userId: string) =>
  (await db().collection('user_sessions').find({ userId }).toArray())
    .map((s) => s._id.toString())
    .sort((a, b) => a.localeCompare(b))

test.skipIf(!on)(
  'approving takes another enrolled device; the pending one never approves itself',
  async () => {
    const v = await vault()

    expect(v.laptop.state).toBe('enrolled')
    await expect(approveVaultDevice(v.userId, v.phone.id, v.phoneSession)).rejects.toMatchObject({
      code: 'vault_approver_required',
    })
    await expect(approveVaultDevice(v.userId, v.phone.id, v.otherSession)).rejects.toMatchObject({
      code: 'vault_approver_required',
    })
    await expect(approveVaultDevice(v.userId, v.phone.id)).rejects.toMatchObject({
      code: 'vault_approver_required',
    })
    expect((await approveVaultDevice(v.userId, v.phone.id, v.laptopSession)).state).toBe('enrolled')
  },
)

test.skipIf(!on)(
  'a removed device that still has its session cannot come back and approve itself',
  async () => {
    const v = await vault()

    await approveVaultDevice(v.userId, v.phone.id, v.laptopSession)
    const result = await removeVaultDevice(v.userId, v.phone.id, v.laptopSession)

    expect(result).toEqual({ sessionEnded: true })
    // Its session is gone; the others, the remover's included, stay.
    expect(await sessionsLeft(v.userId)).toEqual(
      [v.laptopSession, v.otherSession].sort((a, b) => a.localeCompare(b)),
    )
    // Even with a session left (one not tied to it), the same key under a new id waits and cannot approve itself.
    const again = await addVaultDevice(
      v.userId,
      'Phone again',
      v.phoneKey.publicKey,
      v.otherSession,
    )

    expect(again.state).toBe('pending')
    await expect(approveVaultDevice(v.userId, again.id, v.otherSession)).rejects.toMatchObject({
      code: 'vault_approver_required',
    })
  },
)

test.skipIf(!on)(
  'removing takes another enrolled device or the device itself, and never the last one',
  async () => {
    const v = await vault()

    await expect(removeVaultDevice(v.userId, v.phone.id, v.otherSession)).rejects.toMatchObject({
      code: 'vault_approver_required',
    })
    // A pending device may take itself out; its own session is the caller's, so none is ended.
    expect(await removeVaultDevice(v.userId, v.phone.id, v.phoneSession)).toEqual({
      sessionEnded: false,
    })
    expect(await sessionsLeft(v.userId)).toContain(v.phoneSession)
    // The laptop is the last enrolled device: it stays, even when it asks.
    await expect(removeVaultDevice(v.userId, v.laptop.id, v.laptopSession)).rejects.toMatchObject({
      code: 'vault_last_enrolled',
    })
  },
)

test.skipIf(!on)(
  'a device with no tied session is removed and the person is told to sign it out',
  async () => {
    const v = await vault()
    const old = await addVaultDevice(v.userId, 'Old', deviceKey().publicKey)

    await approveVaultDevice(v.userId, old.id, v.laptopSession)
    expect(await removeVaultDevice(v.userId, old.id, v.laptopSession)).toEqual({
      sessionEnded: false,
    })
    expect(await sessionsLeft(v.userId)).toHaveLength(3)
  },
)

test.skipIf(!on)(
  'the last reader of an item still keeps its device (no data lost by removal)',
  async () => {
    const v = await vault()

    await approveVaultDevice(v.userId, v.phone.id, v.laptopSession)
    await putVaultItem(
      v.userId,
      'only-phone',
      'fixture',
      [{ deviceId: v.phone.id, wrapped: 'fixture' }],
      null,
    )
    await expect(removeVaultDevice(v.userId, v.phone.id, v.laptopSession)).rejects.toMatchObject({
      code: 'vault_last_device',
    })
    expect(await sessionsLeft(v.userId)).toContain(v.phoneSession)
  },
)

test.skipIf(!on)(
  'a session proves it holds an enrolled device key: once, fresh, for itself',
  async () => {
    const v = await vault()
    const at = { userId: v.userId, sessionId: v.otherSession, deviceId: v.laptop.id }
    const challenge = await challengeDevice(v.userId, v.otherSession, v.laptop.id)

    // Wrong key, then the right answer to a challenge already used.
    await expect(
      proveDevice(
        v.userId,
        v.otherSession,
        challenge.challengeId,
        answer(v.phoneKey, at, challenge),
      ),
    ).rejects.toMatchObject({ code: 'vault_proof_failed' })
    await expect(
      proveDevice(
        v.userId,
        v.otherSession,
        challenge.challengeId,
        answer(v.laptopKey, at, challenge),
      ),
    ).rejects.toMatchObject({ code: 'vault_proof_failed' })
    // Another session cannot answer a challenge made for this one.
    const second = await challengeDevice(v.userId, v.otherSession, v.laptop.id)

    await expect(
      proveDevice(v.userId, v.phoneSession, second.challengeId, answer(v.laptopKey, at, second)),
    ).rejects.toMatchObject({ code: 'vault_proof_failed' })
    // Expired.
    const third = await challengeDevice(v.userId, v.otherSession, v.laptop.id)

    await proofs().updateOne(
      { _id: third.challengeId },
      { $set: { expiresAt: new Date(Date.now() - 1) } },
    )
    await expect(
      proveDevice(v.userId, v.otherSession, third.challengeId, answer(v.laptopKey, at, third)),
    ).rejects.toMatchObject({ code: 'vault_proof_failed' })
    // Right key, fresh: the session now counts as the laptop and may approve the phone.
    const fourth = await challengeDevice(v.userId, v.otherSession, v.laptop.id)

    expect(
      await proveDevice(
        v.userId,
        v.otherSession,
        fourth.challengeId,
        answer(v.laptopKey, at, fourth),
      ),
    ).toEqual({ deviceId: v.laptop.id })
    expect((await approveVaultDevice(v.userId, v.phone.id, v.otherSession)).state).toBe('enrolled')
    // Attempts are limited per session: four were asked for above, one more is the last.
    await challengeDevice(v.userId, v.otherSession, v.laptop.id)
    await expect(challengeDevice(v.userId, v.otherSession, v.laptop.id)).rejects.toMatchObject({
      code: 'vault_proof_limit',
    })
    expect(PROOFS_PER_WINDOW).toBe(5)
  },
)

test.skipIf(!on)('adding the same key from another session does not move the tie', async () => {
  const v = await vault()

  await addVaultDevice(v.userId, 'Laptop copy', v.laptopKey.publicKey, v.otherSession)
  const laptop = await db()
    .collection('vault_devices')
    .findOne({ _id: v.laptop.id as never })

  expect(laptop?.sessionId).toBe(v.laptopSession)
})

test.skipIf(!on)('with the switch off, the server keeps its earlier behavior', async () => {
  process.env.MEXERICA_VAULT_APPROVAL_V2 = 'false'
  const v = await vault()

  expect((await approveVaultDevice(v.userId, v.phone.id, v.phoneSession)).state).toBe('enrolled')
  expect(await removeVaultDevice(v.userId, v.phone.id, v.otherSession)).toEqual({})
  expect(await sessionsLeft(v.userId)).toContain(v.phoneSession)
  await expect(challengeDevice(v.userId, v.otherSession, v.laptop.id)).rejects.toMatchObject({
    status: 404,
  })
})

test.skipIf(!on)(
  'the removed device and its session go together: a failure mid-removal keeps both',
  async () => {
    const v = await vault()

    await approveVaultDevice(v.userId, v.phone.id, v.laptopSession)
    const drop = spyOn(entries, 'dropEntryKeys').mockImplementationOnce(async () => {
      throw new Error('cancel before commit')
    })

    try {
      await expect(removeVaultDevice(v.userId, v.phone.id, v.laptopSession)).rejects.toThrow(
        'cancel before commit',
      )
    } finally {
      drop.mockRestore()
    }
    expect(await sessionsLeft(v.userId)).toContain(v.phoneSession)
    expect(await db().collection('vault_devices').countDocuments({ userId: v.userId })).toBe(2)
  },
)

test.skipIf(!on)(
  'after the commit, a tunnel that does not close leaves the session ended all the same',
  async () => {
    const v = await vault()

    await approveVaultDevice(v.userId, v.phone.id, v.laptopSession)
    const close = spyOn(tunnels, 'closeSessionTunnels').mockImplementationOnce(async () => {
      throw new Error('tunnel service down')
    })

    try {
      expect(await removeVaultDevice(v.userId, v.phone.id, v.laptopSession)).toEqual({
        sessionEnded: true,
      })
    } finally {
      close.mockRestore()
    }
    expect(await sessionsLeft(v.userId)).toEqual(
      [v.laptopSession, v.otherSession].sort((a, b) => a.localeCompare(b)),
    )
    // Asked again, nothing else goes: the device is gone and no other session is touched.
    await expect(removeVaultDevice(v.userId, v.phone.id, v.laptopSession)).rejects.toMatchObject({
      status: 404,
    })
    expect(await sessionsLeft(v.userId)).toHaveLength(2)
  },
)

/** An item an earlier vault left: its devices are gone. */
const leftBehind = (userId: string) =>
  db()
    .collection('vault_items')
    .insertOne({
      _id: randomUUID() as never,
      userId,
      name: 'left-behind',
      ciphertext: 'fixture',
      keys: [{ deviceId: randomUUID(), wrapped: 'fixture' }],
      createdAt: new Date(),
      updatedAt: new Date(),
    })

test.skipIf(!on)(
  'an account that had a vault never gets a first device on its own again',
  async () => {
    const fresh = await account()

    expect((await addVaultDevice(fresh, 'First', deviceKey().publicKey)).state).toBe('enrolled')
    const used = await account()

    await leftBehind(used)
    expect((await addVaultDevice(used, 'New phone', deviceKey().publicKey)).state).toBe('pending')
    process.env.MEXERICA_VAULT_APPROVAL_V2 = 'false'
    const before = await account()

    await leftBehind(before)
    expect((await addVaultDevice(before, 'New phone', deviceKey().publicKey)).state).toBe(
      'enrolled',
    )
  },
)

test('the proof vector every app checks against matches the server', () => {
  const vector = JSON.parse(
    readFileSync(new URL('./proof-vectors.json', import.meta.url), 'utf8'),
  ) as Record<string, string>
  const pkcs8 = Buffer.concat([
    Buffer.from('302e020100300506032b656e04220420', 'hex'),
    Buffer.from(vector.devicePrivateKey!, 'base64'),
  ])
  const shared = diffieHellman({
    privateKey: createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' }),
    publicKey: createPublicKey({
      key: Buffer.concat([X25519_SPKI, Buffer.from(vector.ephemeral!, 'base64')]),
      format: 'der',
      type: 'spki',
    }),
  })

  expect(
    proofAnswer(shared, {
      userId: vector.userId!,
      challengeId: vector.challengeId!,
      deviceId: vector.deviceId!,
      nonce: Buffer.from(vector.nonce!, 'base64'),
    }).toString('base64'),
  ).toBe(vector.answer!)
})

test.skipIf(!on)('a computer alone never counts as the device that approves', async () => {
  const v = await vault()
  const box = await addDevice(v.userId, 'Box', deviceKey().publicKey, {
    userId: v.userId,
    deviceId: randomUUID(),
  })

  await approveVaultDevice(v.userId, box.id, v.laptopSession)
  // The Box is enrolled, but the laptop is the last device that can approve: it stays.
  await expect(removeVaultDevice(v.userId, v.laptop.id, v.laptopSession)).rejects.toMatchObject({
    code: 'vault_last_enrolled',
  })
  // A session tied to the Box approves nothing.
  await db()
    .collection('vault_devices')
    .updateOne({ _id: box.id as never }, { $set: { sessionId: v.otherSession } })
  await expect(approveVaultDevice(v.userId, v.phone.id, v.otherSession)).rejects.toMatchObject({
    code: 'vault_approver_required',
  })
  // With a second device of the person's own, the laptop may go, and the Box may go too.
  await approveVaultDevice(v.userId, v.phone.id, v.laptopSession)
  expect(await removeVaultDevice(v.userId, v.laptop.id, v.phoneSession)).toEqual({
    sessionEnded: true,
  })
  expect(await removeVaultDevice(v.userId, box.id, v.phoneSession)).toEqual({ sessionEnded: true })
})

test.skipIf(!on)(
  'with the switch off, the last device with a Box beside it still leaves',
  async () => {
    process.env.MEXERICA_VAULT_APPROVAL_V2 = 'false'
    const v = await vault()
    const box = await addDevice(v.userId, 'Box', deviceKey().publicKey, {
      userId: v.userId,
      deviceId: randomUUID(),
    })

    await approveVaultDevice(v.userId, box.id, v.laptopSession)
    expect(await removeVaultDevice(v.userId, v.laptop.id, v.laptopSession)).toEqual({})
  },
)
