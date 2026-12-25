// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isDeepStrictEqual } from 'node:util'
import {
  decisionErrorFor,
  isActionIntent,
  isErrorForSource,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import type {
  ActionIntent,
  CuaGateResult,
  DecisionConfig,
  SkybergaErrorCode,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { DecisionFailure } from './decision-client.ts'
import type { PauseReason } from './session-controller.ts'

/** Each blocker keeps its own cause, so a missing signal never reads as "you are using the Mac". */
export const blockerError = (reason: PauseReason): SkybergaErrorCode =>
  reason === 'secureInput'
    ? 'secure_input'
    : reason === 'tapLost'
      ? 'tap_lost'
      : reason === 'disconnected'
        ? 'comm_error'
        : 'busy_human'
/** Only a pause the person caused reads as "you are using the Mac". */
export const pauseError = (reason: PauseReason): SkybergaErrorCode =>
  reason === 'approvalExpired'
    ? 'approval_expired'
    : reason === 'approvalDeclined'
      ? 'cancelled'
      : blockerError(reason)

/** A gate answer, or a blocker on this Mac named by its own cause. */
export type Admission = CuaGateResult | { kind: 'blocked'; error: SkybergaErrorCode }
export const gateError = (gate: Exclude<Admission, { kind: 'allowed' }>): SkybergaErrorCode =>
  gate.kind === 'blocked' ? gate.error : gate.kind

export function resolutionError(
  source: DecisionConfig['source'],
  error: SkybergaErrorCode | DecisionFailure,
): SkybergaErrorCode {
  const reason =
    (error === 'budget_exhausted' ||
      error === 'cloud_unavailable' ||
      error === 'byok_unavailable') &&
    !isErrorForSource(source, error)
      ? 'offline'
      : error

  return decisionErrorFor(source, reason)
}

export function sameIntent(a: ActionIntent, b: unknown, resolve = false): b is ActionIntent {
  if (!isActionIntent(b)) return false
  const { snapshotId: _a, ...first } = a.target
  const { snapshotId: _b, ...second } = b.target

  return (
    a.action === b.action &&
    a.requestId === b.requestId &&
    isDeepStrictEqual(a.grant, b.grant) &&
    isDeepStrictEqual(a.args, b.args) &&
    isDeepStrictEqual(a.browser, b.browser) &&
    (resolve
      ? first.windowId === second.windowId && first.appPid === second.appPid
      : isDeepStrictEqual(first, second))
  )
}
