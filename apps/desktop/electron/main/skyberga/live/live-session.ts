// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { LivePauseReason } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { SessionSnapshot } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { createLiveController } from './live-controller.ts'

type Live = Pick<
  ReturnType<typeof createLiveController>,
  'snapshot' | 'suspend' | 'sync' | 'resume'
>

const reasonOf = (
  snapshot: Extract<SessionSnapshot, { state: 'paused_human' }>,
): LivePauseReason =>
  snapshot.pauseReason === 'secureInput'
    ? 'secure_input'
    : snapshot.pauseReason === 'disconnected'
      ? 'provider_disconnected'
      : 'user_interrupted'

/**
 * Live pauses and goes on with the session: one Continue for both. It goes on only when the
 * session's own pause is what took it off the air, never after a pause Live had by itself.
 */
export function followSession(live: Live) {
  let held: LivePauseReason | null = null

  return (snapshot: SessionSnapshot) => {
    if (snapshot.state === 'paused_human') {
      const before = live.snapshot()?.broadcast
      const reason = reasonOf(snapshot)

      if (before && before.state !== 'live_off' && before.state !== 'live_paused') held = reason
      // Escape reaches Live first: it is the same pause, seen from the other side.
      else if (before?.pausedReason === 'user_interrupted') held = 'user_interrupted'
      live.suspend(reason)
    } else if (snapshot.state === 'stopped') {
      held = null
      live.suspend('consent_revoked')
    }
    live.sync(snapshot.state === 'stopped' ? null : snapshot)
    if (held && snapshot.state === 'idle') {
      const reason = held

      held = null
      live.resume(reason)
    }
  }
}
