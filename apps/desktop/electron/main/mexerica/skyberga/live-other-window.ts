// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isOwnApp } from '../../../mexerica/own-desktop.ts'
import { confirmReason } from './confirm-policy.ts'
import { OPEN_WATCH } from './live-open-url.ts'
import { titled } from './other-windows.ts'
import { watchFor } from './step-evidence.ts'

import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { Deps, LiveDirectResult } from './live-actions.ts'
import type { CaptureAdmission } from './safety-gate.ts'

/** Brings another window of the app in front to the front, by its title. */
export function liveOtherWindow(
  deps: Pick<Deps, 'checkOpen' | 'surface' | 'windows'>,
  ready: (grant: SkybergaGrant, signal: AbortSignal) => boolean,
  refusal: (kind: Exclude<CaptureAdmission['kind'], 'allowed'>) => LiveDirectResult,
) {
  return async (
    grant: SkybergaGrant,
    wanted: string,
    signal: AbortSignal,
  ): Promise<LiveDirectResult> => {
    const { windows } = deps
    const admitted = deps.checkOpen(grant)

    if (admitted.kind !== 'allowed') return refusal(admitted.kind)
    const front = deps.surface()

    if (!front || !windows) return 'not_found'
    const { appPid, bundleId, appName } = front

    if (isOwnApp({ pid: appPid, bundleId, name: appName })) return 'protected_app'
    const [one, other] = titled(await windows.list(front), wanted)

    if (!one) return 'not_found'
    if (other) return 'target_changed'
    if (confirmReason({ appName, bundleId, windowTitle: one.title })) return 'protected_app'
    if (!ready(grant, signal) || deps.checkOpen(grant).kind !== 'allowed') return 'live_paused'
    if (deps.surface()?.windowId !== front.windowId) return 'target_changed'
    if (!(await windows.raise(one))) return 'failed'
    const seen = await watchFor(
      () => (deps.surface()?.windowId === one.windowId ? true : null),
      signal,
      OPEN_WATCH,
    )

    return seen ? 'done' : 'unconfirmed'
  }
}
