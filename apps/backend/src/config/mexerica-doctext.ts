// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { bool, boundedInt } from './env'

const MiB = 1024 * 1024

export type MexericaDoctextSettings = {
  enabled: boolean
  maxInputBytes: number
  timeoutMs: number
  skipMaterialize: boolean
}

export function mexericaDoctextConfig(): MexericaDoctextSettings {
  return {
    enabled: bool('MEXERICA_DOCTEXT_ENABLED', true),
    maxInputBytes: boundedInt('MEXERICA_DOCTEXT_MAX_INPUT_BYTES', 25 * MiB, {
      min: MiB,
      max: 100 * MiB,
    }),
    timeoutMs: boundedInt('MEXERICA_DOCTEXT_TIMEOUT_MS', 30_000, {
      min: 1_000,
      max: 120_000,
    }),
    skipMaterialize: bool('MEXERICA_DOCTEXT_SKIP_MATERIALIZE', true),
  }
}
