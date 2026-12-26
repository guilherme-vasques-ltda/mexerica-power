// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { LivePauseReason } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { isOwnApp } from '../../../mexerica/own-desktop.ts'
import type { CaptureAdmission, Surface } from '../../mexerica/skyberga/safety-gate.ts'

/**
 * Why Live has to pause for the window in front, or null when it may go on. Live follows the
 * person from window to window: any ordinary window the gate admits is fine, and only a
 * protected app or a busy person pauses it. Between windows, or with no window it may see in
 * front, Live keeps listening and the picture waits for the next window.
 */
export function surfacePause(
  access: CaptureAdmission,
  focused: () => boolean,
): LivePauseReason | null {
  if (access.kind === 'allowed') return null
  if (access.kind === 'busy_human') return 'user_interrupted'

  return access.kind === 'policy_denied' && focused() ? 'protected_app' : null
}

/**
 * The window in front, or null when it is Mexerica's own. The person turns Live on from there, so
 * it counts as no window to see: Live keeps listening, and the gate still refuses its picture.
 */
export function besideOwnApp<T extends Pick<Surface, 'appPid' | 'bundleId' | 'appName'>>(
  front: T | null,
): T | null {
  return front && isOwnApp({ pid: front.appPid, bundleId: front.bundleId, name: front.appName })
    ? null
    : front
}

/** Live may see the lost connection first. The session pauses for it and takes Live along. */
export function linkLost(core: {
  connected: () => boolean
  controller: { revokeOnDisconnect: () => void }
}): boolean {
  if (core.connected()) return false
  core.controller.revokeOnDisconnect()

  return true
}

/**
 * Why Live has to pause for what it sees. It only waits for the next window when the window is
 * the one thing missing: a lost connection, a held capture or an unfinished input cleanup pause.
 */
export function sightPause(options: {
  access: CaptureAdmission
  /** Looks at the window in front again, which holds the process: only a refusal asks for it. */
  focused: () => boolean
  /** Something other than the window in front keeps Live from seeing. */
  blocked: boolean
  /** macOS said no Screen Recording, and Live sends the screen. */
  screenMissing: boolean
}): LivePauseReason | null {
  if (options.blocked) return surfacePause(options.access, options.focused) ?? 'window_lost'
  if (options.screenMissing) return 'screen_permission'

  return surfacePause(options.access, options.focused)
}
