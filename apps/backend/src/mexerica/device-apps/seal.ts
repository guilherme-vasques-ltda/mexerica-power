// The answer of a sealed app (the location and the health summary), sealed on the iPhone to a key this replica makes for that one call
// (MEP-194). The iPhone answers through whichever replica it reaches, and the answer comes back
// over Redis pub/sub (bodies.ts): sealed, it is readable only in the memory of the
// replica whose tool asked, and then in the tool's result for the model. X25519, HKDF-SHA256 with
// the call's id as salt, and AES-256-GCM; the iPhone's side is MexericaDeviceAppsSeal.swift.
import {
  createDecipheriv,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
} from 'node:crypto'

import { refusal } from './transport'

import type { DeviceAppResult } from './transport'
import type { DeviceAppId } from './types'
import type { KeyObject } from 'node:crypto'

export const SEAL_INFO = 'mexerica-device-apps-seal-v1'
const KEY_BYTES = 32
const NONCE_BYTES = 12
const TAG_BYTES = 16
const MAX_BOX_BYTES = 65_536
const NOT_SHARED: Partial<Record<DeviceAppId, string>> = {
  location: 'The iPhone did not share the location.',
  health:
    'The iPhone did not share the health summary. It may be locked, or the person has not chosen what Mexerica may read yet, in the app under Device apps.',
}
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/

export type CallSeal = {
  /** The public half, raw and in base64, that goes to the iPhone with the call. */
  key: string
  /** The answer's data, or undefined when it is not `{ sealed: { key, box } }` for this call. */
  open: (data: unknown) => unknown
}

const bytes = (text: unknown, max: number): Buffer | null =>
  typeof text === 'string' && text.length <= (max * 4) / 3 + 4 && BASE64.test(text)
    ? Buffer.from(text, 'base64')
    : null

const only = (value: unknown, keys: string[]): Record<string, unknown> | null =>
  value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value)
    .sort((a, b) => a.localeCompare(b))
    .join() === keys.join()
    ? (value as Record<string, unknown>)
    : null

/** The iPhone's key and the box, when the data is exactly `{ sealed: { key, box } }` and sized right. */
function boxOf(data: unknown): { theirs: Buffer; box: Buffer } | null {
  const sealed = only(only(data, ['sealed'])?.sealed, ['box', 'key'])
  const theirs = bytes(sealed?.key, KEY_BYTES)
  const box = bytes(sealed?.box, MAX_BOX_BYTES)

  return theirs?.length === KEY_BYTES && box && box.length > NONCE_BYTES + TAG_BYTES
    ? { theirs, box }
    : null
}

/**
 * What may travel on for a sealed call, checked before anything is published: an answer that is
 * only a well-formed box, or an error with its code alone. Null for anything else.
 */
export function sealedAnswer(app: DeviceAppId, result: DeviceAppResult): DeviceAppResult | null {
  if (!result.ok) return refusal(result.error.code, NOT_SHARED[app] ?? 'The iPhone did not answer.')

  return boxOf(result.data) ? result : null
}

function opened(privateKey: KeyObject, callId: string, data: unknown): unknown {
  const sealed = boxOf(data)

  if (!sealed) return undefined
  const { theirs, box } = sealed

  try {
    const publicKey = createPublicKey({
      key: { kty: 'OKP', crv: 'X25519', x: theirs.toString('base64url') },
      format: 'jwk',
    })
    const shared = diffieHellman({ privateKey, publicKey })
    const key = Buffer.from(hkdfSync('sha256', shared, callId, SEAL_INFO, KEY_BYTES))
    const decipher = createDecipheriv('aes-256-gcm', key, box.subarray(0, NONCE_BYTES))

    decipher.setAuthTag(box.subarray(box.length - TAG_BYTES))
    const plain = Buffer.concat([
      decipher.update(box.subarray(NONCE_BYTES, box.length - TAG_BYTES)),
      decipher.final(),
    ])

    return JSON.parse(plain.toString('utf8')) as unknown
  } catch {
    return undefined
  }
}

/** A key pair for one call; the private half never leaves this object. */
export function sealFor(
  callId: string,
  pair: { privateKey: KeyObject; publicKey: KeyObject } = generateKeyPairSync('x25519'),
): CallSeal {
  const { privateKey } = pair

  return {
    key: Buffer.from(pair.publicKey.export({ format: 'jwk' }).x ?? '', 'base64url').toString(
      'base64',
    ),
    open: (data) => opened(privateKey, callId, data),
  }
}
