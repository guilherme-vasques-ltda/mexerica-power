// The iPhone's side of seal.ts for the tests: what MexericaDeviceAppsSeal.swift sends back.
import {
  createCipheriv,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
} from 'node:crypto'

import { SEAL_INFO } from './seal'

import type { KeyObject } from 'node:crypto'

const raw = (key: KeyObject) =>
  Buffer.from(key.export({ format: 'jwk' }).x ?? '', 'base64url').toString('base64')

/** `{ sealed: { key, box } }`: the data sealed to the server's key for this call. */
export function sealedOnIphone(key: string, callId: string, data: unknown) {
  const mine = generateKeyPairSync('x25519')
  const server = createPublicKey({
    key: { kty: 'OKP', crv: 'X25519', x: Buffer.from(key, 'base64').toString('base64url') },
    format: 'jwk',
  })
  const shared = diffieHellman({ privateKey: mine.privateKey, publicKey: server })
  const nonce = randomBytes(12)
  const cipher = createCipheriv(
    'aes-256-gcm',
    Buffer.from(hkdfSync('sha256', shared, callId, SEAL_INFO, 32)),
    nonce,
  )
  const body = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()])

  return {
    sealed: {
      key: raw(mine.publicKey),
      box: Buffer.concat([nonce, body, cipher.getAuthTag()]).toString('base64'),
    },
  }
}
