import { isDeepStrictEqual } from 'node:util'

import { record } from '../../../../../shared/mexerica/json-shape.ts'

import { metaPdfError } from './connection.ts'

import type { MetaPdfScope } from './connection.ts'

export const metaPdfModel = 'muse-spark-1.3'
export const metaPdfOutputTokens = 1024
const modelContextTokens = 1_048_576
const inputMicrosPerMillion = 1_250_000
const outputMicrosPerMillion = 4_250_000
const reviewedAt = Date.UTC(2026, 11, 20)
const pricingExpiresAt = Date.UTC(2027, 0, 20)

export type MetaPdfAccessProof = Readonly<{
  scope: MetaPdfScope
  model: typeof metaPdfModel
  operation: 'meta-pdf-inline'
  connectionRevision: string
  payerId: string
  revision: string
  capUsdMicros: number
  expiresAt: number
}>

export const metaPdfScope = ({ server, userId, teamId }: MetaPdfScope) => ({
  server,
  userId,
  teamId,
})
const validCap = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0

export function metaPdfMaximum(now: number) {
  if (!Number.isSafeInteger(now) || now < reviewedAt || now >= pricingExpiresAt)
    throw metaPdfError('cost_unverified')

  return Math.ceil(
    (modelContextTokens * inputMicrosPerMillion + metaPdfOutputTokens * outputMicrosPerMillion) /
      1_000_000,
  )
}

function accessObservation(observation: unknown, scope: MetaPdfScope, connectionRevision: string) {
  const proof = record(observation)

  if (!proof) throw metaPdfError('unavailable')
  const { payerId: payer, revision, expiresAt, capUsdMicros: accessCap } = proof

  if (
    proof.model !== metaPdfModel ||
    proof.operation !== 'meta-pdf-inline' ||
    proof.connectionRevision !== connectionRevision ||
    !isDeepStrictEqual(proof.scope, scope) ||
    typeof payer !== 'string' ||
    !payer ||
    typeof revision !== 'string' ||
    !revision ||
    typeof expiresAt !== 'number' ||
    !Number.isSafeInteger(expiresAt)
  )
    throw metaPdfError('unavailable')

  return { payer, revision, expiresAt, accessCap }
}

export function metaPdfQuote({
  observation,
  scope,
  connectionRevision,
  capUsdMicros,
  now,
}: {
  observation: unknown
  scope: MetaPdfScope
  connectionRevision: string
  capUsdMicros: number
  now: number
}) {
  const { payer, revision, expiresAt, accessCap } = accessObservation(
    observation,
    scope,
    connectionRevision,
  )

  if (expiresAt <= now) throw metaPdfError('unavailable')
  const maxUsdMicros = metaPdfMaximum(now)

  if (
    !validCap(capUsdMicros) ||
    !validCap(accessCap) ||
    maxUsdMicros > Math.min(capUsdMicros, accessCap)
  )
    throw metaPdfError('cost_unverified')

  return { payer, revision, expiresAt: Math.min(expiresAt, pricingExpiresAt), maxUsdMicros }
}
