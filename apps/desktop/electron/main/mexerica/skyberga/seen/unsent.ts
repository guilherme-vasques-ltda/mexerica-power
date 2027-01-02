// Where Skyberga left text that was not sent: a press by its picture may send it. Another page, in a
// tab or a window of its own, or of another site, has none of it.
import { otherTab } from '../step-tab.ts'
import { sameWindow } from '../window-view.ts'

import type { Sight } from '../window-view.ts'

type Place = Pick<Sight, 'tab'> & { window: Pick<Sight['window'], 'appPid' | 'windowId' | 'site'> }

export function createUnsent() {
  let places: Partial<Place>[] = []

  return {
    /** With no window known, it may be in any. */
    typed(window: Place['window'] | undefined, tab: string | undefined) {
      places.push({ window, tab })
    },
    clear() {
      places = []
    },
    any: () => places.length > 0,
    in: (now: Place | null) =>
      places.some(
        ({ window, tab }) =>
          !now ||
          !window ||
          (sameWindow(window, now.window) &&
            !otherTab(tab, now.tab) &&
            (!window.site || !now.window.site || window.site === now.window.site)),
      ),
  }
}
