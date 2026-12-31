import { stub } from './stub.ts'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'

export const webcrypto = globalThis.crypto
export const randomUUID = () => globalThis.crypto.randomUUID()
export const randomInt = (min: number, max?: number) => {
  const [low, high] = max === undefined ? [0, min] : [min, max]

  return (
    low +
    Math.floor((globalThis.crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * (high - low))
  )
}
export const randomBytes = (size: number) => {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(size))

  return Object.assign(bytes, { toString: () => bytesToHex(bytes) })
}
export function createHash(algorithm: string) {
  if (algorithm !== 'sha256') throw new Error(`Not available in the browser: ${algorithm}`)
  const hash = sha256.create()
  const self = {
    update: (data: string | Uint8Array) => {
      hash.update(typeof data === 'string' ? utf8ToBytes(data) : data)

      return self
    },
    // eslint-disable-next-line sonarjs/function-return-type -- Node returns the Buffer or the asked encoding
    digest: (encoding?: string) => {
      const out = hash.digest()

      if (encoding === 'hex') return bytesToHex(out)
      const base64 = btoa(String.fromCharCode(...out))

      if (encoding === 'base64') return base64
      if (encoding === 'base64url')
        return base64
          .replaceAll('+', '-')
          .replaceAll('/', '_')
          .replace(/={1,2}$/u, '')

      return out
    },
  }

  return self
}

const unavailable = (name: string) => () => {
  throw new Error(`Not available in the browser: crypto.${name}`)
}

export const createHmac = unavailable('createHmac')
export const createCipheriv = unavailable('createCipheriv')
export const createDecipheriv = unavailable('createDecipheriv')
export const createPublicKey = () => ({})
export const createPrivateKey = unavailable('createPrivateKey')
export const generateKeyPairSync = unavailable('generateKeyPairSync')
export const sign = unavailable('sign')
export const verify = unavailable('verify')
export const timingSafeEqual = unavailable('timingSafeEqual')
export const getHashes = () => ['sha256']
export const hkdfSync = unavailable('hkdfSync')
export const diffieHellman = unavailable('diffieHellman')
export default { randomUUID, randomBytes, createHash, randomInt }

/** The Vault's key derivation, which this page has no stand-in for: present, refusing once called. */
export const argon2 = stub('node:crypto').argon2
