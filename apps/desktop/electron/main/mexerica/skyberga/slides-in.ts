// The pill slides in from the menu bar. macOS draws it, so it is smooth while this app starts a session.
import { loadNativeGestures } from '../../sidebar-gestures.ts'

import type { BrowserWindow } from 'electron'

/** Shows it for the first time. */
export function slidesIn(bar: {
  win: Pick<BrowserWindow, 'getNativeWindowHandle'>
  show: () => void
}) {
  if (process.platform === 'darwin')
    try {
      loadNativeGestures().slideIn(bar.win.getNativeWindowHandle())
    } catch (error) {
      console.warn('[skyberga] the bar appears without its own movement:', error)
    }
  bar.show()
}
