// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { LivePauseReason } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { SessionSnapshot } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { SkybergaWork } from '../../mexerica/skyberga/work.ts'
import type { createLiveController } from './live-controller.ts'
import { workInCourse } from '../../../../../../packages/skyberga/src/bar.ts'

type Live = Pick<
  ReturnType<typeof createLiveController>,
  'snapshot' | 'suspend' | 'sync' | 'hold' | 'release'
>

const reasonOf = (
  snapshot: Extract<SessionSnapshot, { state: 'paused_human' }>,
): LivePauseReason =>
  snapshot.pauseReason === 'secureInput'
    ? 'secure_input'
    : snapshot.pauseReason === 'disconnected'
      ? 'provider_disconnected'
      : 'user_interrupted'

/** Out of the password field for this long, so going to the next one opens no connection. */
const OUT_MS = 1000

/**
 * Live pauses and goes on with the session: one Continue for both. It goes on only when the
 * session's own pause is what took it off the air, never after a pause Live had by itself. A
 * password field pauses both: leaving it is enough, unless work was cut and waits for the person.
 */
export function followSession(live: Live, work?: Pick<SkybergaWork, 'activity' | 'resume'>) {
  let out: ReturnType<typeof setTimeout> | undefined
  /** What started the pause in course: a password field after the person's own pause changes nothing. */
  let began: string | null = null

  return (snapshot: SessionSnapshot) => {
    const before = live.snapshot()?.broadcast
    const paused = snapshot.state === 'paused_human'

    began = paused ? (began ?? snapshot.pauseReason) : null
    // Live sees the password field, or the protected app it is in, before the session does.
    const field =
      began === 'secureInput' &&
      snapshot.pauseReason === began &&
      (before?.pausedReason === 'secure_input' || before?.pausedReason === 'protected_app')
    const took = paused && live.suspend(reasonOf(snapshot))

    if (snapshot.state === 'stopped') live.suspend('consent_revoked')
    live.sync(snapshot.state === 'stopped' ? null : snapshot)
    // Escape reaches Live first: it is the same pause, seen from the other side.
    if (
      paused &&
      before &&
      before.state !== 'live_off' &&
      (before.state !== 'live_paused' || before.pausedReason === 'user_interrupted' || field)
    )
      live.hold(took || field)
    clearTimeout(out)
    const now = live.snapshot()?.broadcast

    if (
      paused &&
      began === 'secureInput' &&
      snapshot.pauseReason === began &&
      snapshot.canResume &&
      now?.state === 'live_paused' &&
      now.comesBack &&
      work &&
      !workInCourse(work.activity())
    )
      out = setTimeout(() => void work.resume(), OUT_MS)
    if (snapshot.state === 'idle') live.release()
  }
}
