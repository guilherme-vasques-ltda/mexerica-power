// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { oneOf, record } from '../json-shape.ts'

import { instant } from './proof.ts'

import type { Evidence } from './types.ts'

const kinds = [
  'publication',
  'catalog',
  'authorization',
  'proof',
  'implementation',
  'policy',
  'choice',
] as const

function readEvidence(entry: unknown, now: number): Evidence | undefined {
  const fields = record(entry)
  const { kind, reference, observedAt } = fields ?? {}

  if (
    oneOf(kind, kinds) &&
    typeof reference === 'string' &&
    reference.length > 0 &&
    !/\s/u.test(reference) &&
    typeof observedAt === 'string' &&
    instant(observedAt) <= now
  )
    return { kind, reference, observedAt }
}

export function normalizeEvidence(source: unknown, now: number): Evidence[] {
  if (!Array.isArray(source)) return []

  return source.flatMap((entry: unknown) => {
    const evidence = readEvidence(entry, now)

    return evidence ? [evidence] : []
  })
}

export function hasValidEvidence(source: unknown, now: number): boolean {
  return (
    Array.isArray(source) &&
    source.length > 0 &&
    normalizeEvidence(source, now).length === source.length
  )
}
