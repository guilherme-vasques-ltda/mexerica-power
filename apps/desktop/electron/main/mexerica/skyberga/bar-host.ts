// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { screen } from 'electron'

import { createBarSpots } from './bar-spots.ts'
import { giveKeyboardInPlace } from './stays-behind.ts'
import { giveKeyboardBack, nativeHelper } from './windows.ts'

import type { PanelState } from './desktop-session.ts'

/** The real screens for the bar, and what tells it that one came, went or changed. */
export function createBarHost({ dir, root }: { dir: string; root: string }, state: PanelState) {
  const changed = () => state.hud?.screensChanged()

  screen.on('display-added', changed)
  screen.on('display-removed', changed)
  screen.on('display-metrics-changed', changed)

  return {
    options: {
      screens: () => screen.getAllDisplays(),
      cursor: () => screen.getCursorScreenPoint(),
      spots: createBarSpots(dir),
      platform: process.platform,
      giveKeyboardBack:
        process.platform === 'darwin'
          ? giveKeyboardInPlace
          : () => giveKeyboardBack(nativeHelper(root, 'guard')),
    },
    dispose() {
      screen.off('display-added', changed)
      screen.off('display-removed', changed)
      screen.off('display-metrics-changed', changed)
    },
  }
}
