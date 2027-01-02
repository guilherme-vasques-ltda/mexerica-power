// The notes keyring's format (MEP-501): what it holds, how its bytes are read, and the checks and
// codes computed from its keys without revealing them.
import { createHmac } from 'node:crypto'

/**
 * Every key the person still uses here, so a rotation never strands a note; a key no note uses any
 * more leaves `keys` for `retired`, with a check only its holder could compute. `readers` are the
 * devices it was wrapped for, sealed with it, so the server cannot hide that one of them left.
 */
export type Keyring = {
  current: string
  keys: Record<string, string>
  retired?: Record<string, string>
  readers?: string[]
}

const hmac = (key: string, label: string) =>
  createHmac('sha256', Buffer.from(key, 'base64')).update(label)

/** Proves a key was known without revealing it: kept locally and in `retired`. */
export const keyCheck = (key: string) =>
  hmac(key, 'mexerica-project-note/key-check/v1').digest('base64url')

/**
 * What a person compares between two of their devices before a new one trusts the keyring, in the
 * Vault's fingerprint format. Matching it means knowing the key, which the server never does.
 */
export function keyCode(ring: Keyring): string {
  const hex = hmac(ring.keys[ring.current] ?? '', 'mexerica-project-note/key-code/v1')
    .digest('hex')
    .toUpperCase()

  return [0, 4, 8, 12, 16].map((at) => hex.slice(at, at + 4)).join('-')
}

const KEY_ID = /^[A-Za-z0-9_-]{8,64}$/u

/** The keyring's bytes as one this app can use, or null for anything else. */
export function parseKeyring(raw: string): Keyring | null {
  let ring: Partial<Keyring> | null

  try {
    ring = JSON.parse(raw) as Partial<Keyring> | null
  } catch {
    return null
  }
  const keys = ring?.keys

  if (
    !ring ||
    typeof ring.current !== 'string' ||
    !keys ||
    typeof keys !== 'object' ||
    typeof keys[ring.current] !== 'string' ||
    !Object.entries(keys).every(
      ([id, key]) =>
        KEY_ID.test(id) && typeof key === 'string' && Buffer.from(key, 'base64').length === 32,
    )
  )
    return null
  const retired =
    ring.retired && typeof ring.retired === 'object'
      ? Object.fromEntries(
          Object.entries(ring.retired).filter(([, check]) => typeof check === 'string'),
        )
      : undefined

  const readers = Array.isArray(ring.readers)
    ? ring.readers.filter((id): id is string => typeof id === 'string')
    : undefined

  return {
    current: ring.current,
    keys: { ...keys },
    ...(retired ? { retired } : {}),
    ...(readers ? { readers } : {}),
  }
}
