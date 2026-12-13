// Synthetic Access proofs for the management area's tests: a local key pair stands in for Access.
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose'

import type { GestaoAccessSettings } from '@/config/mexerica-gestao'

export const SETTINGS: GestaoAccessSettings = {
  issuer: 'https://team.example.test',
  operatorAudience: 'panel-aud',
  serviceAudience: 'entry-aud',
  serviceClientId: 'worker-client.access',
}

export const NOW = new Date('2099-03-20T12:00:00Z')

const signer = await generateKeyPair('RS256')
const stranger = await generateKeyPair('RS256')
const publicJwk = { ...(await exportJWK(signer.publicKey)), kid: 'k1', alg: 'RS256' }

export const KEYS = createLocalJWKSet({ keys: [publicJwk] })

type Claims = Record<string, unknown>

export async function proof(
  claims: Claims,
  options: { audience?: string; issuer?: string; expiresIn?: number; foreignKey?: boolean } = {},
) {
  const iat = Math.floor(NOW.getTime() / 1000)

  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(options.issuer ?? SETTINGS.issuer)
    .setAudience(options.audience ?? SETTINGS.operatorAudience)
    .setIssuedAt(iat)
    .setExpirationTime(iat + (options.expiresIn ?? 600))
    .sign(options.foreignKey ? stranger.privateKey : signer.privateKey)
}

export const operatorProof = (sub = 'idp-subject-1', options = {}) =>
  proof({ sub, email: 'operator@example.test', type: 'app' }, options)

export const serviceProof = (commonName = SETTINGS.serviceClientId, options = {}) =>
  proof(
    { sub: '', common_name: commonName, type: 'app' },
    {
      audience: SETTINGS.serviceAudience,
      ...options,
    },
  )
