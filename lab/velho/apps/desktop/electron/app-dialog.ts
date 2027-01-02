// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import * as electron from 'electron'

import { appDialogHtml } from './app-dialog-html.ts'

import type { AppDialogOptions } from './app-dialog-html.ts'

/** Main-owned modal without the app preload, scripts, or an approval IPC.
 * The requesting renderer cannot approve its own operation. Each invocation
 * gets its own isolated document and result, including concurrent requests.
 */
export function showAppDialog(
  parent: electron.BrowserWindow | null,
  options: AppDialogOptions,
  signal?: AbortSignal,
): Promise<boolean> {
  return showAppChoice(parent, options, signal).then((choice) => choice === true)
}

export function showAppChoice(
  parent: electron.BrowserWindow | null,
  options: AppDialogOptions & { alternateLabel?: string },
  signal?: AbortSignal,
): Promise<boolean | 'alternate'> {
  if (signal?.aborted || parent?.isDestroyed()) return Promise.resolve(false)
  const height = options.review
    ? Math.min(
        500,
        (parent
          ? electron.screen.getDisplayMatching(parent.getBounds())
          : electron.screen.getPrimaryDisplay()
        ).workAreaSize.height,
      )
    : 330
  const url = `data:text/html;charset=utf-8,${encodeURIComponent(appDialogHtml(options))}`

  return new Promise((resolve) => {
    const win = new electron.BrowserWindow({
      ...(parent ? { parent, modal: true } : {}),
      title: options.title,
      width: 500,
      height,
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
    let settled = false
    const finish = (confirmed: boolean | 'alternate') => {
      if (settled) return
      settled = true
      parent?.removeListener('closed', cancel)
      signal?.removeEventListener('abort', cancel)
      resolve(confirmed)
      if (!win.isDestroyed()) win.destroy()
    }
    const cancel = () => finish(false)

    parent?.once('closed', cancel)
    signal?.addEventListener('abort', cancel, { once: true })
    win.once('closed', cancel)
    win.webContents.once('render-process-gone', cancel)
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event) => {
      event.preventDefault()
      // Only this isolated document may resolve its own prompt. Block all
      // other navigation, including redirects to attacker-provided content.
      if (event.initiator !== win.webContents.mainFrame) return
      const url = new URL(event.url)

      if (url.origin !== 'https://nuphos-dialog.invalid') return
      if (url.pathname === '/cancel') cancel()
      if (url.pathname === '/alternate' && options.alternateLabel) finish('alternate')
      if (url.pathname === '/confirm' && options.confirmLabel) finish(true)
    })
    win.webContents.on('will-redirect', (event) => event.preventDefault())
    win.webContents.on('before-input-event', (event, input) => {
      if (input.key === 'Escape') {
        event.preventDefault()
        cancel()
      }
    })
    win.once('ready-to-show', () => {
      if (!settled) win.show()
    })
    void win.loadURL(url).catch(cancel)
  })
}
