// Small windows that belong to a feature, not to the app's own set: a shortcut that looks for
// "the window in use" must never pick one of these.
import type { BrowserWindow } from 'electron'

const auxiliary = new Set<number>()

export function markAuxiliaryWindow(win: BrowserWindow): void {
  const { id } = win

  auxiliary.add(id)
  win.once('closed', () => auxiliary.delete(id))
}

export const isAuxiliaryWindow = (win: { id: number }): boolean => auxiliary.has(win.id)
