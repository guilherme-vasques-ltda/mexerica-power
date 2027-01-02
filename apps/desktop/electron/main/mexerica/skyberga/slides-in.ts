// The pill slides in from the menu bar. macOS draws it, so it is smooth while this app starts a session.
import { loadNativeGestures } from '../../sidebar-gestures.ts'

import type { BrowserWindow } from 'electron'

type Panel = Pick<BrowserWindow, 'getNativeWindowHandle' | 'isDestroyed' | 'destroy'>

function move(name: 'slideIn' | 'fadeOut', win: Panel) {
  if (process.platform !== 'darwin') return
  try {
    loadNativeGestures()[name](win.getNativeWindowHandle())
  } catch (error) {
    console.warn('[skyberga] the bar comes and goes without its own movement:', error)
  }
}

/** Shows it for the first time. */
export function slidesIn({ win, show }: { win: Panel; show: () => void }) {
  move('slideIn', win)
  show()
}

/** Takes it away for good. */
export function fadesOut(win: Panel | undefined) {
  if (!win || win.isDestroyed()) return
  move('fadeOut', win)
  win.destroy()
}
