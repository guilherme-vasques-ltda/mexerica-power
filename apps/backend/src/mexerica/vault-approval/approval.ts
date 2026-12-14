// Approving or removing a Vault device takes another enrolled device of the person, and removing
// one ends only its own sign-in session (MEP-539). Off unless MEXERICA_VAULT_APPROVAL_V2: with it
// off the server keeps its earlier behavior. A device is tied to a session in two ways only: the
// session that added it, or one that proves it holds the device's key (`proveDevice`).
import {
  createHash,
  createHmac,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto'

import { bool } from '@/config/env'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { revokeUserSession } from '@/lib/identity/sessions'

import type { ClientSession, Collection } from 'mongodb'

export const PROOF_TTL_MS = 5 * 60 * 1000
export const PROOF_WINDOW_MS = 10 * 60 * 1000
export const PROOFS_PER_WINDOW = 5
const PROOF_LABEL = 'mexerica-vault-proof-v1'
const X25519_SPKI = Buffer.from('302a300506032b656e032100', 'hex')

export const approvalEnabled = () => bool('MEXERICA_VAULT_APPROVAL_V2', false)

/** The device as these checks need it: its id, state, key and the session tied to it. */
export type DeviceTie = { _id: string; state: string; publicKey: string; sessionId?: string }

type ProofDoc = {
  _id: string
  userId: string
  sessionId: string
  deviceId: string
  /** SHA-256 of the expected answer; the answer itself is never kept. */
  expected: string
  createdAt: Date
  expiresAt: Date
  /** Answered or tried once: never again. Kept until `purgeAt` so attempts are counted. */
  used?: true
  purgeAt: Date
}

type DeviceDoc = DeviceTie & {
  userId: string
  name: string
  createdAt: Date
  enrolledAt?: Date
  computer?: { userId: string; deviceId: string }
  desktop?: true
}

/** Who asks, as the routes pass it: their session, and the device a removal took out. */
export type Caller = { sessionId?: string; removed?: DeviceTie }

export const proofs = (): Collection<ProofDoc> => db().collection('mexerica_vault_proofs')
const devices = (): Collection<DeviceDoc> => db().collection('vault_devices')

export async function setupVaultApprovalIndexes(): Promise<void> {
  await Promise.all([
    proofs().createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 }),
    proofs().createIndex({ sessionId: 1, createdAt: 1 }),
  ])
}

export async function eraseVaultProofs(userId: string) {
  return proofs().deleteMany({ userId })
}

const field = (value: string | Buffer) => {
  const bytes = typeof value === 'string' ? Buffer.from(value) : value
  const length = Buffer.alloc(4)

  length.writeUInt32BE(bytes.length)

  return Buffer.concat([length, bytes])
}

/** The answer a device that holds the key computes: HMAC over the call, keyed by X25519 ECDH. */
export function proofAnswer(
  shared: Buffer,
  at: { userId: string; sessionId: string; deviceId: string; nonce: Buffer },
) {
  return createHmac('sha256', shared)
    .update(
      Buffer.concat([
        field(PROOF_LABEL),
        field(at.userId),
        field(at.sessionId),
        field(at.deviceId),
        field(at.nonce),
      ]),
    )
    .digest()
}

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

/** A challenge for an enrolled device: only its key opens `ephemeral`, and answers for this session. */
export async function challengeDevice(
  userId: string,
  sessionId: string | undefined,
  deviceId: string,
) {
  if (!approvalEnabled()) throw new AppError(404, 'not_found', 'Not found')
  if (!sessionId)
    throw new AppError(403, 'vault_session_required', 'Sign in on this device to do this')
  const device = await devices().findOne({ _id: deviceId, userId, state: 'enrolled' })

  if (!device) throw new AppError(404, 'not_found', 'Device not found')
  const since = new Date(Date.now() - PROOF_WINDOW_MS)

  if (
    (await proofs().countDocuments({ sessionId, createdAt: { $gte: since } })) >= PROOFS_PER_WINDOW
  )
    throw new AppError(429, 'vault_proof_limit', 'Too many attempts; try again in a few minutes')
  const pair = generateKeyPairSync('x25519')
  const nonce = randomBytes(32)
  const shared = diffieHellman({
    privateKey: pair.privateKey,
    publicKey: createPublicKey({
      key: Buffer.concat([X25519_SPKI, Buffer.from(device.publicKey, 'base64')]),
      format: 'der',
      type: 'spki',
    }),
  })
  const now = new Date()
  const doc: ProofDoc = {
    _id: randomUUID(),
    userId,
    sessionId,
    deviceId,
    expected: sha256(proofAnswer(shared, { userId, sessionId, deviceId, nonce })),
    createdAt: now,
    expiresAt: new Date(now.getTime() + PROOF_TTL_MS),
    purgeAt: new Date(now.getTime() + PROOF_WINDOW_MS),
  }

  await proofs().insertOne(doc)

  return {
    challengeId: doc._id,
    ephemeral: pair.publicKey
      .export({ format: 'der', type: 'spki' })
      .subarray(-32)
      .toString('base64'),
    nonce: nonce.toString('base64'),
    expiresAt: doc.expiresAt.toISOString(),
  }
}

/** Ties this session to the device whose key answered; once, while fresh, for this session only. */
export async function proveDevice(
  userId: string,
  sessionId: string | undefined,
  challengeId: string,
  answer: string,
) {
  if (!approvalEnabled()) throw new AppError(404, 'not_found', 'Not found')
  if (!sessionId)
    throw new AppError(403, 'vault_session_required', 'Sign in on this device to do this')
  const proof = await proofs().findOneAndUpdate(
    { _id: challengeId, userId, sessionId, used: { $exists: false } },
    { $set: { used: true } },
  )
  const given = Buffer.from(answer, 'base64')
  const expected = proof ? Buffer.from(proof.expected, 'hex') : Buffer.alloc(32)
  const matches = timingSafeEqual(Buffer.from(sha256(given), 'hex'), expected)

  if (!proof || proof.expiresAt.getTime() < Date.now() || !matches)
    throw new AppError(403, 'vault_proof_failed', 'This device could not be confirmed; try again')
  const tied = await devices().updateOne(
    { _id: proof.deviceId, userId, state: 'enrolled' },
    { $set: { sessionId } },
  )

  if (tied.matchedCount !== 1) throw new AppError(404, 'not_found', 'Device not found')

  return { deviceId: proof.deviceId }
}

/** An enrolled device of this person, other than `target`, tied to the calling session. */
async function enrolledHere(userId: string, sessionId: string | undefined, target: DeviceTie) {
  if (!sessionId || target.sessionId === sessionId) return false

  return !!(await devices().findOne({
    userId,
    state: 'enrolled',
    sessionId,
    _id: { $ne: target._id },
  }))
}

const notAllowed = () =>
  new AppError(403, 'vault_approver_required', 'Do this from another device already in your Vault')

/** Approving takes another enrolled device; the pending device's own session never approves it. */
export async function assertApprover(
  userId: string,
  sessionId: string | undefined,
  target: DeviceTie,
) {
  if (approvalEnabled() && !(await enrolledHere(userId, sessionId, target))) throw notAllowed()
}

/**
 * Removing takes another enrolled device, or the device itself (its own session). The last
 * enrolled device is never removed: a vault with none would take anyone's next device as its first.
 */
export async function assertRemover(
  userId: string,
  sessionId: string | undefined,
  target: DeviceTie,
  enrolledCount: number,
) {
  if (!approvalEnabled()) return
  const itself = !!target.sessionId && target.sessionId === sessionId

  if (!itself && !(await enrolledHere(userId, sessionId, target))) throw notAllowed()
  if (target.state === 'enrolled' && enrolledCount <= 1)
    throw new AppError(
      409,
      'vault_last_enrolled',
      'This is the last device in your Vault; it stays',
    )
}

/**
 * After the device is gone: ends the one session tied to it, never the caller's and never any
 * other. `false` when there is none, when it is the caller's, or when ending it failed.
 */
export async function endRemovedSession(
  userId: string,
  removed: DeviceTie,
  callerSession: string | undefined,
) {
  if (!removed.sessionId || removed.sessionId === callerSession) return false

  return revokeUserSession(userId, removed.sessionId).catch(() => false)
}

/** The session that added a device is tied to it; another session adding the same key never moves it. */
export async function tieAddedDevice(
  userId: string,
  deviceId: string,
  sessionId: string | undefined,
) {
  if (sessionId)
    await devices().updateOne(
      { _id: deviceId, userId, sessionId: { $exists: false } },
      { $set: { sessionId } },
    )
}

/** The device to approve, checked first (`assertApprover`); null when it is not there. */
export async function approvable(userId: string, deviceId: string, caller: Caller | undefined) {
  const device = await devices().findOne({ _id: deviceId, userId })

  if (device) await assertApprover(userId, caller?.sessionId, device)

  return device
}

/**
 * Deletes the device inside the removal's transaction, once the removal checks pass
 * (`assertRemover`), and keeps it on `caller` for `afterRemoval`. Nothing deleted when absent.
 */
export async function removeChecked(
  userId: string,
  deviceId: string,
  caller: Caller | undefined,
  session: ClientSession,
) {
  const target = await devices().findOne({ _id: deviceId, userId }, { session })

  if (!target) return { deletedCount: 0 }
  const enrolledCount = await devices().countDocuments({ userId, state: 'enrolled' }, { session })

  await assertRemover(userId, caller?.sessionId, target, enrolledCount)
  const removed = await devices().deleteOne({ _id: deviceId, userId }, { session })

  if (caller && removed.deletedCount === 1) caller.removed = target

  return removed
}

/** What the removal answers: nothing with the switch off, else whether the device's session ended. */
export async function afterRemoval(userId: string, caller: Caller) {
  if (!approvalEnabled() || !caller.removed) return {}

  return { sessionEnded: await endRemovedSession(userId, caller.removed, caller.sessionId) }
}
