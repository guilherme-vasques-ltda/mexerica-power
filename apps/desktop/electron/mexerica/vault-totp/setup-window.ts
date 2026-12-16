// The window where the person enters a login's one-time code setup link (MEP-804): apart from
// the chat and the browser, with its own in-memory session, its own preload and no navigation,
// popups, permissions, downloads or devtools. It opens only where the OS keeps it out of screen
// capture (platform.ts); while it is open no agent stream sees the screen or a browser tab
// (capture-guard.ts). It is destroyed when the setup ends.
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { BrowserWindow } from 'electron'

import { t } from '../../main/i18n.ts'

import { holdCapture } from './capture-guard.ts'
import { setupPage } from './setup-page.ts'
import { newSetupNonce } from './setup.ts'

import type { Setups } from './setup.ts'
import type { TotpTarget } from './store.ts'

const here = path.dirname(fileURLToPath(import.meta.url))

/** The window itself; a failure to create it releases the capture hold. */
function openWindow(parent: BrowserWindow | null, nonce: string, release: () => void) {
  try {
    return new BrowserWindow({
      ...(parent ? { parent, modal: true } : {}),
      width: 520,
      height: 600,
      show: false,
      resizable: false,
      minimizable: false,
      fullscreenable: false,
      title: t('Set up one-time codes'),
      webPreferences: {
        preload: path.join(here, 'vault-totp-setup-preload.cjs'),
        partition: `vault-totp-setup-${randomUUID()}`,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        devTools: false,
        spellcheck: false,
        additionalArguments: [`--vault-totp-setup=${nonce}`],
      },
    })
  } catch (error) {
    release()
    throw error
  }
}

/** No capture where the OS allows it, and nothing that leaves the page. */
function lockDown(window: BrowserWindow) {
  const contents = window.webContents

  window.setContentProtection(true)
  window.setMenuBarVisibility(false)
  contents.session.setPermissionRequestHandler((_wc, _permission, grant) => grant(false))
  contents.session.setPermissionCheckHandler(() => false)
  contents.session.on('will-download', (event) => event.preventDefault())
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (event) => event.preventDefault())
  contents.on('will-redirect', (event) => event.preventDefault())
  contents.on('devtools-opened', () => contents.closeDevTools())
  window.once('ready-to-show', () => window.show())
}

export function openSetupWindow(
  setups: Setups,
  parent: BrowserWindow | null,
  at: { target: TotpTarget; title: string; origins: string[] },
): Promise<'saved' | 'cancelled'> {
  return new Promise((resolve) => {
    // Before the window exists: no capture stream runs while it does.
    const release = holdCapture()
    const nonce = newSetupNonce()
    const window = openWindow(parent, nonce, release)
    const contents = window.webContents
    const contentsId = contents.id
    const dismiss = () => {
      if (!window.isDestroyed()) window.destroy()
    }
    const finish = (how: 'saved' | 'cancelled') => {
      resolve(how)
      dismiss()
    }

    // First: however the setup ends, the window's end releases the hold. The outcome comes from
    // setups, so a save already past its commit still reports saved.
    window.on('closed', () => {
      release()
      setups.end(contentsId)
    })
    try {
      setups.begin(contentsId, at.target, finish, nonce, dismiss)
      lockDown(window)
      void contents.loadURL(setupPage(at.title, at.origins)).catch(() => finish('cancelled'))
    } catch {
      finish('cancelled')
    }
  })
}
