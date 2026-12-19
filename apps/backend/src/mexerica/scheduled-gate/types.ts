// Mexerica (MEP-1207): zero-token gate checks for scheduled Triggers and Loops.
// A gate runs before waking the LLM; on `skip`, zero tokens are spent.

export const DEFAULT_GATE_TIMEOUT_MS = 60_000
export const MIN_GATE_TIMEOUT_MS = 1_000
export const MAX_GATE_TIMEOUT_MS = 60_000
export const MAX_GATE_OUTPUT_BYTES = 16_384
export const MAX_GATE_ARGS = 32
export const MAX_GATE_ARG_LENGTH = 1_024
export const MAX_GATE_COMMAND_LENGTH = 512
export const MAX_GATE_URL_LENGTH = 2_048
export const MAX_GATE_EXPECT_BODY_LENGTH = 512
export const MAX_GATE_HEADER_COUNT = 16
export const MAX_GATE_HEADER_NAME_LENGTH = 128
export const MAX_GATE_HEADER_VALUE_LENGTH = 512
export const GATE_KILL_GRACE_MS = 2_000

/** Recorded only when a human owner explicitly configures or approves an `exec` gate. */
export type GateOwnerConsent = {
  approvedBy: string
  approvedAt: Date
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
 * Private, loopback, and link-local hosts are rejected by default to prevent SSRF.
 */
export type HttpGate = {
  kind: 'http'
  url: string
  method?: HttpGateMethod
  headers?: Record<string, string>
  timeoutMs?: number
  /** Expected HTTP status code. Defaults to 200. */
  expectStatus?: number
  /** Optional substring required in the response body (GET only, within the 16 KB cap). */
  expectBodyContains?: string
}

export type ScheduledGate = ExecGate | HttpGate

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
}

export type GateDnsLookup = (hostname: string) => Promise<readonly string[]>

export type GateActor = string | { userId: string; sessionId?: string; agentCaller?: boolean }

export type GateEvaluationContext = {
  ownerUserId: string
  source: 'trigger' | 'loop'
  sourceId: string
  /** Optional overrides for tests. */
  execGatesEnabled?: boolean
  execCommandAllowlist?: readonly string[]
  maxConcurrent?: number
  allowPrivateHttpHosts?: boolean
  childEnv?: Record<string, string>
  dnsLookup?: GateDnsLookup
}
