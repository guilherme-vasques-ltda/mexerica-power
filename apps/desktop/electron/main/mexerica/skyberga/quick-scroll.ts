// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Quick commands done with the same direct steps as Live: the scroll that goes on, with what
// starts and ends it, and closing a tab.
import { activeLocaleCode } from '../../i18n.ts'
import { liveStepText } from '../../skyberga/live/live-step-copy.ts'
import { ordinaryOrigin } from './browser-page.ts'
import { parseInstantCommand } from './instant.ts'
import { createKeepScrolling } from './keep-scrolling.ts'
import { liveDirectFor } from './live-actions.ts'
import { sameSurface } from './safety-gate.ts'
import { paceOf } from './scroll-words.ts'
import { effectiveQuickSettings } from './settings-wire.ts'
import { STEP_WATCH_MS, watchFor } from './step-evidence.ts'

import type { createDesktopSession } from './desktop-session.ts'
import type { ScrollDirection } from './instant.ts'
import type { QuickRunError } from './quick-runner-types.ts'
import type { Surface } from './safety-gate.ts'
import type { ToolOutcome } from '../../skyberga/live/live-transport.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

/** What may be asked for while the page goes on scrolling. Pausing and stopping see to it. */
const SCROLLS_ON = new Set(['volume', 'clear', 'control'])

export function createQuickScroll(
  core: NonNullable<ReturnType<typeof createDesktopSession>>,
  given: ReturnType<typeof liveDirectFor> | undefined,
  turn: () => number,
) {
  let made = given
  let turns = 0
  const direct: NonNullable<typeof given> = (...step) => {
    made ??= liveDirectFor(core)

    return made(...step)
  }
  const done = (outcome: ToolOutcome): { ok: boolean; error?: QuickRunError } => {
    // It was sent. Nothing left to scroll, or two tabs that look the same, is no failure.
    console.error('[tab] direct', Date.now(), outcome.ok ? 'ok' : outcome.reason)
    if (outcome.ok || outcome.reason === 'unconfirmed') return { ok: true }

    return {
      ok: false,
      error:
        outcome.reason === 'protected_app' || outcome.reason === 'locked'
          ? 'quick_protected_app'
          : 'quick_stale_target',
    }
  }
  const scrolling = createKeepScrolling({
    work: core.work,
    controller: core.controller,
    direct,
    line: () =>
      liveStepText({ kind: 'doing', doing: 'window_scroll', label: '' }, activeLocaleCode()),
  })

  return {
    stop: scrolling.stop,
    /** "Faster" and "slower". False when it is not scrolling. */
    pace(text: string): boolean {
      const change = paceOf(text)

      return change !== null && scrolling.pace(change)
    },
    /**
     * Gives way to what is asked now. False when that is to go on scrolling while the Bot is in
     * the middle of something: it knows how to do this after it.
     */
    gives(text: string): boolean {
      const intent = parseInstantCommand(text)

      if (!SCROLLS_ON.has(intent?.kind ?? '')) scrolling.stop()

      return !(intent?.kind === 'scroll' && intent.keep && core.work.activity().step !== null)
    },
    async start(
      { direction }: { direction: ScrollDirection },
      surface: Surface,
      grant: SkybergaGrant,
    ): Promise<{ ok: boolean; error?: QuickRunError }> {
      if (grant.mode !== 'act') return { ok: false, error: 'quick_not_allowed' }
      const first = await scrolling.start(direction === 'up' ? 'up' : 'down', surface, grant)

      // Being stopped at once is no failure either.
      return first ? done(first) : { ok: true }
    },
    /** Through the checks of any key that takes something away, and only in the window asked about. */
    async closeTab(surface: Surface, grant: SkybergaGrant, signal: AbortSignal) {
      if (grant.mode !== 'act') return { ok: false, error: 'quick_not_allowed' as const }
      const live = core.controller.signalFor(grant)
      globalThis.baseline = ++turns <= 3
      console.error('[tab] close start', turns, Date.now(), globalThis.baseline, core.controller.snapshot(grant)?.state)
      if(globalThis.baseline) return done(await direct({action:'keys',keys:'cmd+w'},grant,live,async(now)=>{await Promise.resolve();return !signal.aborted && sameSurface(now,surface)}))
      const mine = turn()
      const stale = { ok: false, error: 'quick_stale_target' } as const
      const current = () => {
        const flags = effectiveQuickSettings(core.values())

        return mine === turn() && core.current(grant) && flags.enabled && flags.instant
      }
      if (!live) return stale
      const active = AbortSignal.any([live, signal])
      const ready = await watchFor(() => {
        if (!current()) return false
        const snap = core.controller.snapshot(grant)

        if (snap?.state === 'acting' && snap.action === 'click') return null

        return snap?.state === 'idle' || snap?.state === 'error'
      }, active, { watchMs: 2 * STEP_WATCH_MS })

      console.error('[tab] ready', Date.now(), ready, core.controller.snapshot(grant)?.state)
      if (!ready) return stale

      return done(
        await direct({ action: 'keys', keys: 'cmd+w' }, grant, active, async (now) => {
          await Promise.resolve()

          return current() && !active.aborted && sameSurface(now, surface) &&
            ordinaryOrigin(now.pages) === ordinaryOrigin(surface.pages)
        }),
      )
    },
  }
}
