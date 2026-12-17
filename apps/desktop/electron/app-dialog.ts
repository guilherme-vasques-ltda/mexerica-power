import { BrowserWindow } from 'electron'

import { appDialogHtml } from './app-dialog-html.ts'
import { pauseScreen } from './main/mexerica/engine/screen-interlock.ts'

import type { AppDialogOptions } from './app-dialog-html.ts'

type GuardedDecision = { signal: AbortSignal; valid: () => boolean }
const focusDelay = 1000
const decisionLifetime = 45_000

/** Main-owned modal without the app preload, scripts, or an approval IPC.
 * The requesting renderer cannot approve its own operation. Each invocation
 * gets its own isolated document and result, including concurrent requests.
 */
export function showAppDialog(
  parent: BrowserWindow | null,
  options: AppDialogOptions,
  guard?: GuardedDecision,
): Promise<boolean> {
  const valid = () => {
    try {
      return (
        !parent?.isDestroyed() &&
        (!guard || (parent !== null && !guard.signal.aborted && guard.valid()))
      )
    } catch {
      return false
    }
  }

  if (!valid()) return Promise.resolve(false)

  return new Promise<boolean>((resolve) => {
    const resume = pauseScreen()
    let win: BrowserWindow | undefined
    let timer: NodeJS.Timeout | undefined
    let settled = false
    const deadline = performance.now() + decisionLifetime
    let focusedSince: number | null = null
    const finish = (confirmed: boolean) => {
      if (settled) return
      settled = true
      clearInterval(timer)
      guard?.signal.removeEventListener('abort', cancel)
      parent?.removeListener('closed', cancel)
      resolve(confirmed)
      if (win && !win.isDestroyed()) win.destroy()
      resume()
    }
    const cancel = () => finish(false)

    try {
      const dialog = new BrowserWindow({
        ...(parent ? { parent, modal: true } : {}),
        ...(guard ? { alwaysOnTop: true, movable: false } : {}),
        title: options.title,
        width: 500,
        height: 330,
        show: false,
        frame: false,
        resizable: false,
        minimizable: false,
        maximizable: false,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          javascript: false,
          devTools: false,
          partition: `dialog-${crypto.randomUUID()}`,
        },
      })

      win = dialog
      parent?.once('closed', cancel)
      dialog.once('closed', cancel)
      dialog.webContents.once('render-process-gone', cancel)
      dialog.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      const live = () => valid() && (!guard || performance.now() < deadline)

      if (guard) {
        const focused = () => {
          if (dialog.isVisible() && dialog.isFocused()) focusedSince ??= performance.now()
        }
        const unfocused = () => {
          focusedSince = null
        }

        dialog.on('show', focused)
        dialog.on('focus', focused)
        dialog.on('blur', unfocused)
        dialog.on('hide', unfocused)
        guard.signal.addEventListener('abort', cancel, { once: true })
        timer = setInterval(() => {
          if (!live()) cancel()
        }, 100)
      }
      dialog.webContents.on('will-navigate', (event) => {
        event.preventDefault()
        // Only this isolated document may resolve its own prompt. Block all
        // other navigation, including redirects to attacker-provided content.
        if (!event.initiator || event.initiator !== dialog.webContents.mainFrame) return
        const url = URL.parse(event.url)

        if (url?.origin !== 'https://nuphos-dialog.invalid') return
        if (url.pathname === '/cancel') cancel()
        if (url.pathname !== '/confirm' || !options.confirmLabel) return
        finish(
          live() &&
            (!guard ||
              (dialog.isVisible() &&
                dialog.isFocused() &&
                focusedSince !== null &&
                performance.now() - focusedSince >= focusDelay)),
        )
      })
      dialog.webContents.on('will-redirect', (event) => event.preventDefault())
      dialog.webContents.on('before-input-event', (event, input) => {
        if (guard && (input.key === 'Enter' || input.code === 'NumpadEnter')) event.preventDefault()
        if (input.key === 'Escape') {
          event.preventDefault()
          cancel()
        }
      })
      dialog.once('ready-to-show', () => {
        try {
          if (!settled && live()) dialog.show()
          else cancel()
        } catch {
          cancel()
        }
      })
      void dialog
        .loadURL(
          `data:text/html;charset=utf-8,${encodeURIComponent(appDialogHtml(options, Boolean(guard)))}`,
        )
        .catch(cancel)
    } catch {
      cancel()
    }
  })
}
