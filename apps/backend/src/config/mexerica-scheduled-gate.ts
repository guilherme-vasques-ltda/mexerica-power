import { bool, boundedInt, optionalList } from './env'

/** Allowlisted host env keys safe to pass into a scheduled exec gate subprocess. */
export const GATE_CHILD_ENV_ALLOWLIST = ['PATH', 'HOME', 'LANG', 'LC_ALL', 'TZ', 'TMPDIR'] as const

const MAX_ENV_VALUE_BYTES = 4096

/**
 * Scheduled zero-token gate checks (MEP-1207).
 *
 * `execGatesEnabled` defaults to `false` and `execCommandAllowlist` defaults to `[]`:
 * local command gates stay disabled unless the server operator opts in, explicitly
 * allowlists approved gate executables, AND the human owner records consent on the gate.
 *
 * `httpGatesEnabled` defaults to `false`: HTTP gates, including ones already stored,
 * make no request until the server operator opts in.
 */
export function mexericaScheduledGateConfig() {
  return {
    execGatesEnabled: bool('MEXERICA_SCHEDULED_EXEC_GATES', false),
    httpGatesEnabled: bool('MEXERICA_SCHEDULED_HTTP_GATES', false),
    execCommandAllowlist: optionalList('MEXERICA_SCHEDULED_EXEC_GATE_ALLOWLIST'),
    maxConcurrent: boundedInt('MEXERICA_SCHEDULED_GATE_MAX_CONCURRENT', 4, { min: 1, max: 16 }),
  }
}

/**
 * Builds a minimal, secret-free environment for a scheduled exec gate subprocess.
 * Lives in `src/config/` so no production file outside config reads `process.env`.
 */
export function buildGateChildEnv(source: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const env: Record<string, string> = {}

  for (const key of GATE_CHILD_ENV_ALLOWLIST) {
    const value = source[key]

    if (typeof value !== 'string' || value.length === 0) continue
    if (value.includes('\0') || value.includes('\n') || value.includes('\r')) continue
    if (Buffer.byteLength(value, 'utf8') > MAX_ENV_VALUE_BYTES) continue
    env[key] = value
  }

  return env
}
