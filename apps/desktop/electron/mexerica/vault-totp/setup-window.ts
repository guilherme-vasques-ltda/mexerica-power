// The window where the person enters a login's one-time code setup link (MEP-804): apart from
// the chat and the browser, with its own in-memory session, its own preload and no navigation,
// popups, permissions, downloads or devtools. It is excluded from screen capture where the OS
// offers that, and destroyed when the setup ends.
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { BrowserWindow } from 'electron'

import { t } from '../../main/i18n.ts'

import { setupPage } from './setup-page.ts'
import { newSetupNonce } from './setup.ts'

import type { Setups } from './setup.ts'

const here = path.dirname(fileURLToPath(import.meta.url))

export function openSetupWindow(
  setups: Setups,
  parent: BrowserWindow | null,
  at: { id: string; revision: number; userId: string; title: string; origins: string[] },
): Promise<'saved' | 'cancelled'> {
  return new Promise((resolve) => {
    const nonce = newSetupNonce()
    const window = new BrowserWindow({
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
    const contents = window.webContents
    const contentsId = contents.id
    const finish = (how: 'saved' | 'cancelled') => {
      resolve(how)
      if (!window.isDestroyed()) window.destroy()
    }

    setups.begin(contentsId, at, finish, nonce)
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
    window.on('closed', () => {
      setups.end(contentsId)
      resolve('cancelled')
    })
    void contents.loadURL(setupPage(at.title, at.origins)).catch(() => finish('cancelled'))
  })
}
