// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isOwnApp } from '../../../mexerica/own-desktop.ts'
import { OPEN_WATCH } from './live-open-url.ts'
import { norm } from './named-alike.ts'
import { leftToPerson, titled, windowAt } from './other-windows.ts'
import { showsPage } from './recipient.ts'
import { sameSurface } from './safety-gate.ts'
import { watchFor } from './step-evidence.ts'

import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { Deps, LiveDirectResult, StillThere } from './live-actions.ts'
import type { CaptureAdmission } from './safety-gate.ts'

/**
 * Brings another window of the app in front to the front, by its title, or by its place in a browser.
 * It never leaves the app, so one that is left to the person stays so. Nobody knows the page at a
 * place: `there` hears of it, for nothing else to be done before it is seen.
 */
export function liveOtherWindow(
  deps: Pick<Deps, 'checkCapture' | 'surface' | 'windows'>,
  ready: (grant: SkybergaGrant, signal: AbortSignal) => boolean,
  refusal: (kind: Exclude<CaptureAdmission['kind'], 'allowed'>) => LiveDirectResult,
) {
  return async (
    grant: SkybergaGrant,
    wanted: string,
    signal: AbortSignal,
    there?: Pick<StillThere, 'inList' | 'unseen'>,
  ): Promise<LiveDirectResult> => {
    const { windows } = deps
    const admitted = deps.checkCapture(grant)

    if (admitted.kind !== 'allowed') return refusal(admitted.kind)
    const front = deps.surface()

    if (!front || !sameSurface(front, admitted.surface)) return 'target_changed'
    const { appPid, bundleId, appName } = front

    if (isOwnApp({ pid: appPid, bundleId, name: appName })) return 'protected_app'
    const browser = showsPage(front)

    if (!windows || (browser && !there?.inList)) return 'not_found'
    const open = await windows.list(front, browser)
    const [one, other] = browser ? [windowAt(front, open, wanted)] : titled(open, wanted)

    if (!browser && titled([{ ...front, title: front.windowTitle }], wanted).length)
      return one ? 'target_changed' : 'done'
    if (!one) return 'not_found'
    if (other) return 'target_changed'
    if (leftToPerson({ appName, bundleId, windowTitle: one.title })) return 'protected_app'
    if (!ready(grant, signal)) return 'live_paused'
    const still = deps.checkCapture(grant)

    if (still.kind !== 'allowed') return refusal(still.kind)
    if (!sameSurface(front, still.surface)) return 'target_changed'
    if (browser && there) there.unseen = true
    if (!(await windows.raise(one))) return 'failed'
    const now = await watchFor(
      () => {
        const seen = deps.surface()

        return seen?.windowId === one.windowId ? seen : null
      },
      signal,
      OPEN_WATCH,
    )

    if (!now) return 'unconfirmed'

    // A page changes its own title while it stays the same window.
    return browser || norm(now.windowTitle) === norm(one.title) ? 'done' : 'target_changed'
  }
}
