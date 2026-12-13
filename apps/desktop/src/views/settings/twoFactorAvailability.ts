import type { MfaStatus } from '../../types'

/**
 * Whether "Turn on" can work here. An older backend sends no `available`, which
 * means "try it": the refusal then comes from setup itself and lands in `refused`.
 */
export function canTurnOnTwoFactor(
  status: Pick<MfaStatus, 'available'>,
  refused: boolean,
): boolean {
  return status.available !== false && !refused
}
