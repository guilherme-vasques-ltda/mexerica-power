// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What is around the fields, kept from the first text of a send, to tell it is the same place.
import { sameSurface } from './safety-gate.ts'
import { otherTab } from './step-tab.ts'
import type { Sight } from './window-view.ts'

/**
 * What typing leaves as it is, since the first text of a send still to come. A long page is read
 * only to a cut, and one thing added above it drops the last one off: a whole reading then has to
 * begin with all that was there, in the same order. Nothing is taken on trust for what fell.
 */
export function surroundings(whole: () => Promise<Sight | null>) {
  let kept: Sight | null = null

  return {
    hold(sight: Sight) {
      kept ??= sight
    },
    drop() {
      kept = null
    },
    async same(now: Sight) {
      if (!kept) return false
      if (now.around === kept.around) return true
      if (!now.screen.cut) return false
      const long = await whole()

      return (
        !!long &&
        sameSurface(long.window, now.window) &&
        !otherTab(now.tab, long.tab) &&
        long.startOf(kept.rows) === kept.around
      )
    },
  }
}
