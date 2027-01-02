// What the person agrees to on the bar lands in the app under it, so that app has to stay in front,
// with the keyboard once the bar is done with it.
import { loadNativeGestures } from '../../sidebar-gestures.ts'

import type { BrowserWindow } from 'electron'

/** On macOS 27 a press on a panel of Electron brings its app forward (electron/electron#53889). */
export function staysBehind(win: Pick<BrowserWindow, 'getNativeWindowHandle'>) {
  if (process.platform !== 'darwin') return
  try {
    if (!loadNativeGestures().keepOthersActive(win.getNativeWindowHandle()))
      console.warn('[skyberga] a press on the bar may bring Mexerica forward on this macOS')
  } catch (error) {
    console.warn('[skyberga] a press on the bar may bring Mexerica forward:', error)
  }
}

/** `win.blur()` takes the window away for an instant, and a question on it would be gone. */
export function giveKeyboardInPlace(win: Pick<BrowserWindow, 'getNativeWindowHandle'>) {
  try {
    loadNativeGestures().giveKeyboardBack(win.getNativeWindowHandle())
  } catch (error) {
    console.warn('[skyberga] the bar goes for an instant to give the keyboard back:', error)
  }
}
