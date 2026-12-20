// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { LivePauseReason } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { CaptureAdmission } from '../../mexerica/skyberga/safety-gate.ts'

/**
 * Why Live has to pause for the window in front, or null when it may go on. Live follows the
 * person from window to window: any ordinary window the gate admits is fine, and only a
 * protected app or a busy person pauses it. Between windows, or with no window it may see in
 * front, Live keeps listening and the picture waits for the next window.
 */
export function surfacePause(access: CaptureAdmission, focused: boolean): LivePauseReason | null {
  if (access.kind === 'allowed') return null
  if (access.kind === 'busy_human') return 'user_interrupted'

  return access.kind === 'policy_denied' && focused ? 'protected_app' : null
}
