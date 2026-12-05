import { createPublicKey, verify } from 'node:crypto'

/**
 * The ed25519 public key whose private half signs this product's release
 * announcements (the update feed's latest*.yml, cli/latest and each CLI
 * archive's .sha256), as its raw 32 bytes in base64. The private key never
 * leaves the publisher's keychain, so a write to the download site alone
 * cannot announce a release.
 */
export const RELEASE_SIGNING_PUBLIC_KEY = 'iN5D/AbC+Naup838PgMN0bnkoY038wXjff6fi+89zxw='

const SPKI_ED25519_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')

/** Whether `signature` (base64, as published beside the file) signs exactly `bytes`. */
export function signedByRelease(
  bytes: Uint8Array,
  signature: string,
  publicKey = RELEASE_SIGNING_PUBLIC_KEY,
): boolean {
  const raw = Buffer.from(signature.trim(), 'base64')

  if (raw.length !== 64) return false
  const key = createPublicKey({
    key: Buffer.concat([SPKI_ED25519_PREFIX, Buffer.from(publicKey, 'base64')]),
    format: 'der',
    type: 'spki',
  })

  return verify(null, bytes, key, raw)
}
