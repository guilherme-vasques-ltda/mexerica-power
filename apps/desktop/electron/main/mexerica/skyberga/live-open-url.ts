// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ordinaryWebDestination } from './browser-page.ts'
import { validateInstantUrl } from './instant.ts'
import { showsPage } from './recipient.ts'
import { sameSurface } from './safety-gate.ts'
import { watchFor } from './step-evidence.ts'
import { otherTab } from './step-tab.ts'
import { withColdFocus } from './windows-open.ts'

import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { AxSnapshot } from './ax-resolver.ts'
import type { Deps, LiveDirectResult, StillThere } from './live-actions.ts'
import type { CaptureAdmission } from './safety-gate.ts'

export const OPEN_WATCH = { watchMs: 10_000, pollMs: 100 }

export function liveOpenUrl(
  deps: Pick<Deps, 'checkOpen' | 'surface' | 'openExternal' | 'prepareColdPage' | 'coldPage'>,
  ready: (grant: SkybergaGrant, signal: AbortSignal) => boolean,
  refusal: (kind: Exclude<CaptureAdmission['kind'], 'allowed'>) => LiveDirectResult,
) {
  return async (
    grant: SkybergaGrant,
    raw: string,
    signal: AbortSignal,
    there?: StillThere,
  ): Promise<LiveDirectResult> => {
    const checked = validateInstantUrl(raw)

    if (!checked.ok) return 'invalid_request'
    const admitted = deps.checkOpen(grant)

    if (admitted.kind !== 'allowed') return refusal(admitted.kind)
    if (!ordinaryWebDestination(checked.url)) return 'locked'
    if (!ready(grant, signal)) return 'live_paused'
    const before = deps.surface()

    try {
      const focus =
        there?.cold && deps.coldPage && (await deps.prepareColdPage?.(checked.url, signal))

      if (there?.cold && !focus) delete there.cold
      if (focus) {
        if (!ready(grant, signal)) return 'live_paused'
        const still = deps.checkOpen(grant)

        if (still.kind !== 'allowed') return refusal(still.kind)
      }
      await deps.openExternal(checked.url)
      const confirm = deps.coldPage

      if (focus && confirm)
        return await withColdFocus(signal, focus, (live) =>
          confirm(checked.url, before, grant, live),
        )
      const seen = await watchFor(
        async () => {
          const front = deps.surface()
          const changed =
            front &&
            (!before || !sameSurface(before, front) || front.windowTitle !== before.windowTitle)

          return changed || (await there?.came?.()) ? true : null
        },
        signal,
        OPEN_WATCH,
      )

      return seen ? 'done' : 'unconfirmed'
    } catch {
      return 'failed'
    }
  }
}

export const showsSite = (state: AxSnapshot | null, url: string) =>
  state !== null && showsPage(state) && state.site === new URL(url).origin

/**
 * Tells when an address just opened is in front. A browser may go to a tab that had it already, and
 * neither the window nor its title says so when both pages are called the same. `there`: the page
 * in front is at that very address, and was not before. One that was there loads again or comes in
 * another tab: what is done on the old one meanwhile would be lost.
 */
export const comes =
  (
    url: string,
    before: AxSnapshot | null,
    look: () => Promise<AxSnapshot | null>,
    there: () => Promise<boolean>,
  ) =>
  async () => {
    // The address alone is read much faster than the page.
    if (await there()) return true
    const now = await look()

    return showsSite(now, url) && (!showsSite(before, url) || otherTab(before?.tab, now?.tab, true))
  }

export async function waitForOpenedOrigin(
  url: string,
  signal: AbortSignal,
  read: (signal: AbortSignal) => Promise<AxSnapshot | null>,
  options: { watchMs: number; pollMs: number },
) {
  const seen = await watchFor(
    async () => (showsSite(await read(signal).catch(() => null), url) ? true : null),
    signal,
    options,
  )

  return seen === true
}
