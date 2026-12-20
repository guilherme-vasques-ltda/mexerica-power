// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { CapabilityStatus, Operation } from '../types.ts'

export type { Operation }
export type VariantStatus = CapabilityStatus

export type VariantQuery = Readonly<{
  provider: string
  channel: string
  model: string | null
  operation: Operation
}>

type DocumentedStatus = Exclude<VariantStatus, 'unknown'>

export type VariantEvidence =
  | Readonly<{ status: DocumentedStatus; source: string; reviewedAt: string }>
  | Readonly<{ status: 'unknown'; source: null; reviewedAt: null }>

type OperationFacts = Readonly<Partial<Record<Operation, DocumentedStatus>>>

export type VariantRule = Readonly<{
  models: readonly (string | null)[]
  channels: readonly string[]
  source: string
  reviewedAt: string
  operations: OperationFacts
}>

export function rule(
  models: string | null | readonly (string | null)[],
  channels: string | readonly string[],
  source: string,
  operations: OperationFacts,
  reviewedAt = '2026-12-20',
): VariantRule {
  return {
    models: typeof models === 'string' || models === null ? [models] : models,
    channels: typeof channels === 'string' ? [channels] : channels,
    source,
    reviewedAt,
    operations,
  }
}
