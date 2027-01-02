// The "só eu" project notes cipher (MEP-501): AES-256-GCM under the person's notes key, a fresh
// 96-bit nonce on every write, and associated data that binds each sealed note to its team,
// project, entry, author, version, key, algorithm and kind, so the server cannot move, replay
// under another version, relabel or downgrade one.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

export const NOTE_ALG = 'A256GCM'
const AAD_TAG = 'mexerica-project-note/v1'
const TAG = 16

export type NoteBinding = {
  teamId: string
  projectId: string
  entryId: string
  authorId: string
  version: number
  keyId: string
  kind: 'note' | 'decision'
}

/** Canonical bytes: a JSON array in a fixed order, so no field can bleed into its neighbour. */
export function noteAad(b: NoteBinding): Buffer {
  return Buffer.from(
    JSON.stringify([
      AAD_TAG,
      b.teamId,
      `project:${b.projectId}`,
      b.entryId,
      b.authorId,
      b.version,
      b.keyId,
      NOTE_ALG,
      b.kind,
    ]),
  )
}

export const newNoteKey = () => randomBytes(32)
export const newKeyId = () => randomBytes(16).toString('base64url')

export function sealNote(key: Buffer, binding: NoteBinding, text: string) {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, nonce).setAAD(noteAad(binding))
  const sealed = Buffer.concat([
    cipher.update(Buffer.from(text, 'utf-8')),
    cipher.final(),
    cipher.getAuthTag(),
  ])

  return {
    ciphertext: sealed.toString('base64'),
    nonce: nonce.toString('base64'),
    keyId: binding.keyId,
    alg: NOTE_ALG,
  }
}

/** The note's text, or null when the key, the bytes or any bound field does not match. */
export function openNote(
  key: Buffer,
  binding: NoteBinding,
  sealed: { ciphertext: string; nonce: string },
): string | null {
  try {
    const bytes = Buffer.from(sealed.ciphertext, 'base64')
    const nonce = Buffer.from(sealed.nonce, 'base64')

    if (bytes.length < TAG || nonce.length !== 12) return null
    const decipher = createDecipheriv('aes-256-gcm', key, nonce).setAAD(noteAad(binding))

    decipher.setAuthTag(bytes.subarray(bytes.length - TAG))

    return Buffer.concat([
      decipher.update(bytes.subarray(0, bytes.length - TAG)),
      decipher.final(),
    ]).toString('utf-8')
  } catch {
    return null
  }
}
