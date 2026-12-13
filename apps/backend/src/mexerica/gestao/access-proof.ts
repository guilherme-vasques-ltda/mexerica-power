// Checks the signed proof Cloudflare Access puts on every request it lets through
// (Cf-Access-Jwt-Assertion). Two proofs reach the private entry: the operator's, from the panel's
// Access application, and the service's, from the Access application in front of the entry itself.
import { createRemoteJWKSet, errors, jwtVerify } from 'jose'

import type { GestaoAccessSettings } from '@/config/mexerica-gestao'
import type { JWTPayload, JWTVerifyGetKey } from 'jose'

export type AccessKeys = JWTVerifyGetKey

/** The operator, by who signed the proof and their stable id there; never by the e-mail. */
export type OperatorIdentity = { issuer: string; subject: string }

export type ProofResult<T> = { ok: true; value: T } | { ok: false; reason: ProofFailure }

export type ProofFailure = 'missing' | 'expired' | 'invalid' | 'wrong-kind'

const keySets = new Map<string, AccessKeys>()

/** Access publishes its signing keys at a fixed path of the team domain. */
export function accessKeysFor(issuer: string): AccessKeys {
  let keys = keySets.get(issuer)

  if (!keys) {
    keys = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`))
    keySets.set(issuer, keys)
  }

  return keys
}

async function verify(
  token: string | undefined,
  audience: string,
  settings: GestaoAccessSettings,
  keys: AccessKeys,
  now: Date,
): Promise<ProofResult<JWTPayload>> {
  if (!token) return { ok: false, reason: 'missing' }
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer: settings.issuer,
      audience,
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'iat'],
      currentDate: now,
      clockTolerance: 30,
    })

    return { ok: true, value: payload }
  } catch (error) {
    return { ok: false, reason: error instanceof errors.JWTExpired ? 'expired' : 'invalid' }
  }
}

/** A person's proof from the panel's application. A service token's proof is not a person. */
export async function verifyOperatorProof(
  token: string | undefined,
  settings: GestaoAccessSettings,
  keys: AccessKeys = accessKeysFor(settings.issuer),
  now = new Date(),
): Promise<ProofResult<OperatorIdentity>> {
  const result = await verify(token, settings.operatorAudience, settings, keys, now)

  if (!result.ok) return result
  const { sub, common_name: commonName } = result.value as JWTPayload & { common_name?: unknown }

  if (typeof sub !== 'string' || !sub || commonName !== undefined)
    return { ok: false, reason: 'wrong-kind' }

  return { ok: true, value: { issuer: settings.issuer, subject: sub } }
}

/** The service token's proof from the entry's own application, minted for the panel's Worker. */
export async function verifyServiceProof(
  token: string | undefined,
  settings: GestaoAccessSettings,
  keys: AccessKeys = accessKeysFor(settings.issuer),
  now = new Date(),
): Promise<ProofResult<{ clientId: string }>> {
  const result = await verify(token, settings.serviceAudience, settings, keys, now)

  if (!result.ok) return result
  const { sub, common_name: commonName } = result.value as JWTPayload & { common_name?: unknown }

  if (sub || commonName !== settings.serviceClientId) return { ok: false, reason: 'wrong-kind' }

  return { ok: true, value: { clientId: commonName } }
}
