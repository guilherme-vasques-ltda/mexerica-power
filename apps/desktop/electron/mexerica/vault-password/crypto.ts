// The Vault password's cryptography (MEP-1017), byte for byte the server's client-contract.json
// (apps/backend/src/mexerica/vault-password), which every app checks against the same vectors. The
// password derives a key with Argon2id on this device; that key seals the Vault key's private half
// with AES-256-GCM, bound to the person, the settings, the salt and the public half. The server
// keeps the seal and can open nothing.
import * as nodeCrypto from 'node:crypto'

import { argon2idAsync } from '@noble/hashes/argon2.js'

import { gcmOpen, gcmSeal, generateDeviceKey, publicKeyFromPrivate } from '../../vault/crypto.ts'

export type SecretKind = 'password' | 'generated'
export type Kdf = { name: 'argon2id'; memoryKiB: number; iterations: number; parallelism: number }

export const DEFAULT_KDF: Kdf = {
  name: 'argon2id',
  memoryKiB: 65_536,
  iterations: 3,
  parallelism: 1,
}
/** What this app derives with at most: a server asking for more is refused. */
export const KDF_LIMITS = {
  minMemoryKiB: 19_456,
  maxMemoryKiB: 262_144,
  minIterations: 2,
  maxIterations: 10,
  maxParallelism: 4,
}
export const MIN_PASSWORD_LENGTH = 12

const SEAL_LABEL = 'mexerica-vault-password-v1'
const ENDORSE_LABEL = 'mexerica-vault-endorse-v1'
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

const field = (value: string) => {
  const bytes = Buffer.from(value)
  const length = Buffer.alloc(4)

  length.writeUInt32BE(bytes.length)

  return Buffer.concat([length, bytes])
}

export function normalizeSecret(kind: SecretKind, secret: string): string {
  return kind === 'password'
    ? secret.normalize('NFC')
    : secret.toUpperCase().replace(/[^A-Z2-7]/g, '')
}

/** A key the app makes for the person: 24 characters, about 120 bits, in groups of four. */
export function newRecoveryKey(): string {
  const chars = [...nodeCrypto.randomBytes(24)].map((byte) => BASE32[byte % 32])

  return Array.from({ length: 6 }, (_, at) => chars.slice(at * 4, at * 4 + 4).join('')).join('-')
}

export function checkKdf(kdf: Kdf): void {
  const ok =
    kdf.name === 'argon2id' &&
    kdf.memoryKiB >= KDF_LIMITS.minMemoryKiB &&
    kdf.memoryKiB <= KDF_LIMITS.maxMemoryKiB &&
    kdf.iterations >= KDF_LIMITS.minIterations &&
    kdf.iterations <= KDF_LIMITS.maxIterations &&
    kdf.parallelism >= 1 &&
    kdf.parallelism <= KDF_LIMITS.maxParallelism

  if (!ok) throw new Error('Vault password settings out of range')
}

type NativeArgon2 = (
  algorithm: 'argon2id',
  params: {
    message: Buffer
    nonce: Buffer
    parallelism: number
    tagLength: number
    memory: number
    passes: number
  },
  callback: (error: Error | null, derived: Buffer) => void,
) => void

/** Argon2id: Node's own when this runtime has it, else a pure JS one with the same output. */
export async function deriveKey(
  kind: SecretKind,
  secret: string,
  salt: Buffer,
  kdf: Kdf,
  native: NativeArgon2 | null = (nodeCrypto as unknown as { argon2?: NativeArgon2 }).argon2 ?? null,
): Promise<Buffer> {
  checkKdf(kdf)
  const message = Buffer.from(normalizeSecret(kind, secret), 'utf8')
  const params = {
    message,
    nonce: salt,
    parallelism: kdf.parallelism,
    tagLength: 32,
    memory: kdf.memoryKiB,
    passes: kdf.iterations,
  }

  if (native) {
    const derived = await new Promise<Buffer | null>((resolve) => {
      try {
        native('argon2id', params, (error, out) => resolve(error ? null : out))
      } catch {
        resolve(null)
      }
    })

    if (derived) return derived
  }

  return Buffer.from(
    await argon2idAsync(message, salt, {
      t: kdf.iterations,
      m: kdf.memoryKiB,
      p: kdf.parallelism,
      dkLen: 32,
    }),
  )
}

export type SealBinding = {
  userId: string
  kind: SecretKind
  kdf: Kdf
  salt: string
  publicKey: string
}

export function sealAad(at: SealBinding): Buffer {
  const settings = `argon2id:m=${String(at.kdf.memoryKiB)},t=${String(at.kdf.iterations)},p=${String(at.kdf.parallelism)}`

  return Buffer.concat([
    field(SEAL_LABEL),
    field(at.userId),
    field(at.kind),
    field(settings),
    field(at.salt),
    field(at.publicKey),
  ])
}

export function sealVaultKey(
  derived: Buffer,
  privateKey: Buffer,
  at: SealBinding,
  nonce: Buffer = nodeCrypto.randomBytes(12),
): string {
  return Buffer.concat([nonce, gcmSeal(derived, nonce, sealAad(at), privateKey)]).toString('base64')
}

/** The Vault key's private half, or null when this secret does not open the seal. */
export function openVaultKey(derived: Buffer, sealed: string, at: SealBinding): Buffer | null {
  const bytes = Buffer.from(sealed, 'base64')

  if (bytes.length !== 60) return null
  try {
    const privateKey = gcmOpen(derived, bytes.subarray(0, 12), sealAad(at), bytes.subarray(12))

    // The seal is bound to its public half; the key inside must be that half's own.
    return publicKeyFromPrivate(privateKey).toString('base64') === at.publicKey ? privateKey : null
  } catch {
    return null
  }
}

/** Opens the record's seal with `secret`; null when it does not open. */
export async function openRecord(
  record: Omit<SealBinding, 'userId'> & { sealed: string },
  userId: string,
  secret: string,
): Promise<Buffer | null> {
  const derived = await deriveKey(
    record.kind,
    secret,
    Buffer.from(record.salt, 'base64'),
    record.kdf,
  )

  return openVaultKey(derived, record.sealed, { userId, ...record })
}

/** A device endorsed with the Vault key: only a holder of that key makes or checks one. */
export function endorsementMac(
  vaultPrivateKey: Buffer,
  at: { userId: string; deviceId: string; devicePublicKey: string },
): string {
  const key = Buffer.from(
    nodeCrypto.hkdfSync('sha256', vaultPrivateKey, Buffer.alloc(0), ENDORSE_LABEL, 32),
  )

  return nodeCrypto
    .createHmac('sha256', key)
    .update(
      Buffer.concat([
        field(ENDORSE_LABEL),
        field(at.userId),
        field(at.deviceId),
        field(at.devicePublicKey),
      ]),
    )
    .digest('base64')
}

export function endorsementMatches(
  vaultPrivateKey: Buffer,
  mac: string,
  at: { userId: string; deviceId: string; devicePublicKey: string },
): boolean {
  const expected = Buffer.from(endorsementMac(vaultPrivateKey, at), 'base64')
  const given = Buffer.from(mac, 'base64')

  return given.length === expected.length && nodeCrypto.timingSafeEqual(given, expected)
}

export const newVaultKey = generateDeviceKey
