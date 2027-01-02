import { classifyUpdaterError, updaterTelemetryError } from '../main/updater-error.ts'

export type UpdateFailureReason = 'offline' | 'feed' | 'download' | 'install'
export type UpdatePhase = 'check' | 'download' | 'install'

export type UpdateFailure = { reason: UpdateFailureReason; detail: string }

const MAX_DETAIL = 300

/** Why an update step failed, and a short technical line with paths and ids masked. */
export function describeUpdateFailure(err: unknown, phase: UpdatePhase): UpdateFailure {
  const error = err instanceof Error ? err : new Error(String(err))
  const detail = updaterTelemetryError(error).message.replace(/\s+/g, ' ').slice(0, MAX_DETAIL)
  const offline = phase !== 'install' && classifyUpdaterError(error.message) === 'network'
  const reason = failureReason(phase, offline)

  return { reason, detail }
}

function failureReason(phase: UpdatePhase, offline: boolean): UpdateFailureReason {
  if (phase === 'install') return 'install'
  if (offline) return 'offline'

  return phase === 'check' ? 'feed' : 'download'
}
