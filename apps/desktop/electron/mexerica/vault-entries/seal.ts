// How a typed Vault entry is sealed (MEP-561). One random 32-byte key per saved revision, wrapped
// for each device with the legacy items' HPKE under its own info. Two subkeys from it by HKDF, one
// for the summary (type and title, for the list) and one for the body (the whole entry), each
// sealed with AES-256-GCM. The associated data binds each to its person, id and revision, so a
// server cannot move a blob to another entry, another person or another revision unnoticed.
// The id is always the lowercase UUID the server keeps; seal-vectors.json pins the bytes.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto'

import { unwrapWithInfo, wrapWithInfo } from '../../vault/crypto.ts'

export const ENTRY_KEY_INFO = Buffer.from('mexerica-vault/v2 entry-key')

export type Bound = { userId: string; id: string }
export type Purpose = 'summary' | 'body'

const subkey = (entryKey: Buffer, purpose: Purpose) =>
  Buffer.from(hkdfSync('sha256', entryKey, Buffer.alloc(0), `mexerica-vault/v2 ${purpose}`, 32))

const aad = (purpose: Purpose, { userId, id }: Bound, revision: number) =>
  Buffer.from(['mexerica-vault/v2', purpose, userId, id, String(revision)].join('\0'))

export const newEntryKey = () => randomBytes(32)

export function sealPart(
  entryKey: Buffer,
  purpose: Purpose,
  bound: Bound,
  revision: number,
  plain: Buffer,
  nonce: Buffer = randomBytes(12),
): string {
  const cipher = createCipheriv('aes-256-gcm', subkey(entryKey, purpose), nonce).setAAD(
    aad(purpose, bound, revision),
  )

  return Buffer.concat([nonce, cipher.update(plain), cipher.final(), cipher.getAuthTag()]).toString(
    'base64',
  )
}

export function openPart(
  entryKey: Buffer,
  purpose: Purpose,
  bound: Bound,
  revision: number,
  sealed: string,
): Buffer {
  const bytes = Buffer.from(sealed, 'base64')

  if (bytes.length < 12 + 16) throw new Error('too short')
  const decipher = createDecipheriv(
    'aes-256-gcm',
    subkey(entryKey, purpose),
    bytes.subarray(0, 12),
  ).setAAD(aad(purpose, bound, revision))

  decipher.setAuthTag(bytes.subarray(bytes.length - 16))

  return Buffer.concat([decipher.update(bytes.subarray(12, bytes.length - 16)), decipher.final()])
}

const wrapAad = ({ userId, id }: Bound) => Buffer.from([userId, id].join('\0'))

export const wrapEntryKey = (entryKey: Buffer, bound: Bound, publicKey: Buffer) =>
  wrapWithInfo(entryKey, ENTRY_KEY_INFO, wrapAad(bound), publicKey)

export const unwrapEntryKey = (wrapped: string, bound: Bound, privateKey: Buffer) =>
  unwrapWithInfo(wrapped, ENTRY_KEY_INFO, wrapAad(bound), privateKey)

/** A document's file: sealed under a key of its own, bound to its person and object id. */
export type FileBound = { userId: string; object: string }

const fileAad = ({ userId, object }: FileBound) =>
  Buffer.from(['mexerica-vault/v2', 'file', userId, object].join('\0'))

export function sealFile(
  fileKey: Buffer,
  bound: FileBound,
  plain: Buffer,
  nonce = randomBytes(12),
) {
  const cipher = createCipheriv('aes-256-gcm', fileKey, nonce).setAAD(fileAad(bound))

  return Buffer.concat([nonce, cipher.update(plain), cipher.final(), cipher.getAuthTag()])
}

export function openFile(fileKey: Buffer, bound: FileBound, sealed: Buffer): Buffer {
  if (sealed.length < 12 + 16) throw new Error('too short')
  const decipher = createDecipheriv('aes-256-gcm', fileKey, sealed.subarray(0, 12)).setAAD(
    fileAad(bound),
  )

  decipher.setAuthTag(sealed.subarray(sealed.length - 16))

  return Buffer.concat([decipher.update(sealed.subarray(12, sealed.length - 16)), decipher.final()])
}
