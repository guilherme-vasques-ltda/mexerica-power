// Mexerica (MEP-1207): zero-token gate checks for scheduled Triggers and Loops.
// A gate runs before waking the LLM; on `skip`, zero tokens are spent.
import type { ReadsDeps } from './reads/runner'
import type { ReadsGate } from './reads/types'
import type { HostLookup, pinnedRequest } from '@/lib/net/safe-outbound'

export const DEFAULT_GATE_TIMEOUT_MS = 60_000
export const MIN_GATE_TIMEOUT_MS = 1_000
export const MAX_GATE_TIMEOUT_MS = 60_000
export const MAX_GATE_OUTPUT_BYTES = 16_384
export const MAX_GATE_ARGS = 32
export const MAX_GATE_ARG_LENGTH = 1_024
export const MAX_GATE_COMMAND_LENGTH = 512
export const MAX_GATE_URL_LENGTH = 2_048
export const MAX_GATE_EXPECT_BODY_LENGTH = 512
export const GATE_KILL_GRACE_MS = 2_000

/** Recorded only when a human owner explicitly configures or approves an `exec` gate. */
export type GateOwnerConsent = {
  approvedBy: string
  approvedAt: Date
  /** Mexerica (MEP-1574): set when the owner takes the consent back; the gate then reads nothing. */
  revokedAt?: Date
}

/**
 * Runs a single executable directly with `shell: false` and a minimal allowlisted env.
 * Exit code 0 passes; any non-zero exit code, timeout, spawn error, or limit skips (fail-closed).
 */
export type ExecGate = {
  kind: 'exec'
  command: string
  args?: string[]
  /** Working directory (optional, must be free of NUL bytes/newlines). */
  cwd?: string
  timeoutMs?: number
  ownerConsent: GateOwnerConsent
}

export type HttpGateMethod = 'GET' | 'HEAD'

/**
 * Performs a read-only HTTPS request and checks the status code and optional body substring.
 * The destination is resolved once, checked against private and reserved ranges, and the
 * connection is pinned to that address. No custom headers are stored or sent.
 */
export type HttpGate = {
  kind: 'http'
  url: string
  method?: HttpGateMethod
  timeoutMs?: number
  /** Expected HTTP status code. Defaults to 200. */
  expectStatus?: number
  /** Optional substring required in the response body (GET only, within the 16 KB cap). */
  expectBodyContains?: string
}

export type { ReadsGate }

export type ScheduledGate = ExecGate | HttpGate | ReadsGate

export type GateDecision = 'pass' | 'skip'

export type GateEvaluationResult = {
  decision: GateDecision
  kind: ScheduledGate['kind']
  reason: string
  /** True when the gate skipped due to an operational/config error rather than "nothing changed". */
  errored?: boolean
  durationMs: number
  exitCode?: number | null
  statusCode?: number
  outputBytes?: number
  truncated?: boolean
  /** One-time checks only: the start of a text answer. Never logged. */
  excerpt?: string
  /** Reads gates only: a fixed sentence we built from counts and statuses, added to a waking message. */
  wakeNote?: string
  /** Reads gates only: the consent the pass was made under; the waking delivery carries it. */
  consentStamp?: string
}

export type GateActor = string | { userId: string; sessionId?: string; agentCaller?: boolean }

export type GateEvaluationContext = {
  ownerUserId: string
  source: 'trigger' | 'loop' | 'workflow' | 'check'
  sourceId: string
  /** Optional overrides for tests. */
  execGatesEnabled?: boolean
  execCommandAllowlist?: readonly string[]
  httpGatesEnabled?: boolean
  maxConcurrent?: number
  childEnv?: Record<string, string>
  lookup?: HostLookup
  request?: typeof pinnedRequest
  /** One-time checks (MEP-1554): keep up to this many characters of a text answer. */
  excerptChars?: number
  /** Reads gates (MEP-1574): the team of the Trigger or Loop, and the seams tests replace. */
  teamId?: string
  readsGatesEnabled?: boolean
  reads?: Partial<ReadsDeps>
}
