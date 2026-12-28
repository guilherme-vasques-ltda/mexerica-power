// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ipcMain, session } from 'electron'

import { apiUrl } from '../api-endpoint.ts'
import { startProfiles, resolvePartition } from '../mexerica/browser-profiles/main.ts'
import { WEB_BASE_URL } from '../web-base-url.ts'

import { browserExtensionChannels } from './browser-extensions/channels.ts'
import { browserSession } from './browser-extensions/manage.ts'
import { watchBrowserPasskeys } from './browser-passkeys.ts'
import { holdBrowserDownload } from './browser-downloads.ts'
import { grantsMicrophone } from './media-permission.ts'
import { guardImageRedirects } from './mexerica/image-redirect-guard.ts'
import { blockOriginHost } from './mexerica/origin-host-block.ts'
import { initWebviewGuard } from './webview-guard.ts'

/**
 * Fast security guards, media permission rules, and extension IPC registration.
 * Runs before any window exists so the very first window gets `will-attach-webview`.
 */
export function initBrowserSessionGuards() {
  initWebviewGuard(resolvePartition)
  startProfiles()
  blockOriginHost(session.defaultSession)
  guardImageRedirects(session.defaultSession, () => ({
    page: process.env.VITE_DEV_SERVER_URL || 'app://./index.html',
    serverOrigins: [apiUrl(), WEB_BASE_URL],
  }))
  watchBrowserPasskeys(browserSession())
  session.defaultSession.on('will-download', (event, item) => {
    if (!event.defaultPrevented) holdBrowserDownload(item)
  })
  // The app's own session: the composer's voice input may use the microphone. Every other
  // permission is still granted, as Electron does when a session has no handler.
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) => {
    if (permission !== 'media') {
      callback(true)

      return
    }
    const { mediaTypes } = details as { mediaTypes?: string[] }

    callback(
      grantsMicrophone(
        details.requestingUrl,
        mediaTypes,
        process.env.VITE_DEV_SERVER_URL || 'app://./index.html',
      ),
    )
  })
  for (const [name, handler] of Object.entries(browserExtensionChannels))
    ipcMain.handle(name, handler as never)
}
