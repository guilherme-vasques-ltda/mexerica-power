import { webcrypto } from 'node:crypto'

import type { TokenStore } from '../../../auth/token-store.ts'

const curve = { name: 'ECDSA', namedCurve: 'P-256' } as const

export function chromePageKeys(secure: TokenStore) {
  const loading = new Map<string, Promise<webcrypto.CryptoKeyPair | null>>()

  async function open(name: string, create: boolean) {
    const stored = await secure.get(name)
    let own: webcrypto.JsonWebKey
    let peer: webcrypto.JsonWebKey

    if (stored !== null) {
      const pair = JSON.parse(stored) as {
        privateKey: webcrypto.JsonWebKey
        publicKey: webcrypto.JsonWebKey
      }

      own = pair.privateKey
      peer = pair.publicKey
    } else {
      if (!create) return null
      const made = await webcrypto.subtle.generateKey(curve, true, ['sign', 'verify'])

      const [privateKey, publicKey] = await Promise.all([
        webcrypto.subtle.exportKey('jwk', made.privateKey),
        webcrypto.subtle.exportKey('jwk', made.publicKey),
      ])

      own = privateKey
      peer = publicKey
      await secure.set(name, JSON.stringify({ privateKey: own, publicKey: peer }))
    }
    const [privateKey, publicKey] = await Promise.all([
      webcrypto.subtle.importKey('jwk', own, curve, false, ['sign']),
      webcrypto.subtle.importKey('jwk', peer, curve, true, ['verify']),
    ])

    return { privateKey, publicKey }
  }

  return (account: string, create = false) => {
    if (!account) return Promise.resolve(null)
    const name = `skyberga-page:${account}`
    const prior = loading.get(name) ?? Promise.resolve(null)
    const start = prior.then((key) => key ?? open(name, create)).catch(() => null)

    loading.set(name, start)

    return start.finally(() => {
      if (loading.get(name) === start) loading.delete(name)
    })
  }
}
