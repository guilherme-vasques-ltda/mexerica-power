import { createHash } from 'node:crypto'

/** The SHA-256 of some text or bytes, in hexadecimal. */
export const sha256Hex = (data: Uint8Array | string) =>
  createHash('sha256').update(data).digest('hex')
