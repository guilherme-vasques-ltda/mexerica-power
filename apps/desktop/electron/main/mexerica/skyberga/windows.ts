// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What changes for Skyberga on Windows: one native helper does the work of the Mac's guard and executor.
import { execFile, execFileSync } from 'node:child_process'
import { join } from 'node:path'

import type { BrowserWindow } from 'electron'
import type { ServerConfig } from '../../local-runtime/cua-host.ts'

export const nativeHelper = (root: string, name: 'guard' | 'executor') =>
  join(
    root,
    process.platform === 'linux'
      ? 'skyberga-x11.py'
      : process.platform === 'win32'
        ? 'skyberga-windows.exe'
        : `skyberga-${name}`,
  )

/** Electron leaves the keyboard with the taskbar when the bar lets go of it, not with the app under it. */
export function giveKeyboardBack(helper: string) {
  try {
    execFileSync(helper, ['--give-back'], { timeout: 1000, stdio: 'ignore' })
  } catch {
    // The person can still click the app.
  }
}

export type GiveBack = (win: BrowserWindow) => void

/** The bar stops taking the keyboard, and stays on the screen with the question it may have. */
export function letKeyboardGo(win: BrowserWindow, giveBack?: GiveBack) {
  // Asking Windows again would take the keyboard from the app that has it now.
  const has =
    process.platform === 'win32'
      ? win.isFocusable()
      : process.platform === 'darwin' && win.isFocused()

  if (process.platform !== 'win32' || has) win.setFocusable(false)
  if (has) giveBack?.(win)
}

/** The driver of this computer, with the helper letting go of what a cut step left down. */
export const windowsDriver = (config: ServerConfig | null, helper: string): ServerConfig | null =>
  config && {
    ...config,
    releaseInputOnInterrupt: () =>
      new Promise<void>((resolve, reject) => {
        execFile(helper, ['--release-input'], { timeout: 1500, killSignal: 'SIGKILL' }, (error) =>
          error ? reject(new Error('Input cleanup failed', { cause: error })) : resolve(),
        )
      }),
  }
