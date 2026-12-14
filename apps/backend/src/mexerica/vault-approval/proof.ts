// The proof that ties a sign-in session to a Vault device it holds the key of (MEP-539): X25519
// ECDH with a key made for the one challenge, answered as an HMAC over the call. Single use, short
// lived, compared in constant time and limited per session; the answer itself is never kept.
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

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { approvalEnabled, devices } from './approval'

import type { Collection } from 'mongodb'

export const PROOF_TTL_MS = 5 * 60 * 1000
export const PROOF_WINDOW_MS = 10 * 60 * 1000
export const PROOFS_PER_WINDOW = 5
const PROOF_LABEL = 'mexerica-vault-proof-v1'
const X25519_SPKI = Buffer.from('302a300506032b656e032100', 'hex')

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

export const proofs = (): Collection<ProofDoc> => db().collection('mexerica_vault_proofs')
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

/**
 * The answer a device that holds the key computes: HMAC over the call, keyed by X25519 ECDH. The
 * challenge id stands for the session: the challenge is kept for the one session that asked, and
 * an app knows the id it was given but not its session's.
 */
export function proofAnswer(
  shared: Buffer,
  at: { userId: string; challengeId: string; deviceId: string; nonce: Buffer },
) {
  return createHmac('sha256', shared)
    .update(
      Buffer.concat([
        field(PROOF_LABEL),
        field(at.userId),
        field(at.challengeId),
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
  const challengeId = randomUUID()
  const doc: ProofDoc = {
    _id: challengeId,
    userId,
    sessionId,
    deviceId,
    expected: sha256(proofAnswer(shared, { userId, challengeId, deviceId, nonce })),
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
