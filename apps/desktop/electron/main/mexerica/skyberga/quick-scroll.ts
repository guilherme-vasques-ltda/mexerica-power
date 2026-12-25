// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The scroll that goes on, as a quick command: when it starts, and what else asked ends it.
import { activeLocaleCode } from '../../i18n.ts'
import { liveStepText } from '../../skyberga/live/live-step-copy.ts'
import { parseInstantCommand } from './instant.ts'
import { createKeepScrolling } from './keep-scrolling.ts'
import { liveDirectFor } from './live-actions.ts'
import { paceOf } from './scroll-words.ts'

import type { createDesktopSession } from './desktop-session.ts'
import type { ScrollDirection } from './instant.ts'
import type { QuickRunError } from './quick-runner-types.ts'
import type { Surface } from './safety-gate.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

/** What may be asked for while the page goes on scrolling. Pausing and stopping see to it. */
const SCROLLS_ON = new Set(['volume', 'clear', 'control'])

export function createQuickScroll(
  core: NonNullable<ReturnType<typeof createDesktopSession>>,
  given?: ReturnType<typeof liveDirectFor>,
) {
  let direct = given
  const scrolling = createKeepScrolling({
    work: core.work,
    controller: core.controller,
    direct: (...step) => {
      direct ??= liveDirectFor(core)

      return direct(...step)
    },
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

      // Nothing left to scroll is no failure, and neither is being stopped at once.
      if (!first || first.ok || first.reason === 'unconfirmed') return { ok: true }
      if (first.reason === 'protected_app' || first.reason === 'locked')
        return { ok: false, error: 'quick_protected_app' }

      return { ok: false, error: 'quick_stale_target' }
    },
  }
}
