// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ipcMain, session } from 'electron'

import { apiUrl } from '../api-endpoint.ts'
import { WEB_BASE_URL } from '../web-base-url.ts'

import { browserExtensionChannels } from './browser-extensions/channels.ts'
import { initBrowserExtensions } from './browser-extensions/host.ts'
import { logError } from './browser-extensions/log.ts'
import { browserSession } from './browser-extensions/manage.ts'
import { watchBrowserPasskeys } from './browser-passkeys.ts'
import { grantsMicrophone } from './media-permission.ts'
import { guardImageRedirects } from './mexerica/image-redirect-guard.ts'
import { blockOriginHost } from './mexerica/origin-host-block.ts'
import { initWebviewGuard } from './webview-guard.ts'

/**
 * Fast security guards, media permission rules, and extension IPC registration.
 * Runs before any window exists so the very first window gets `will-attach-webview`.
 */
export function initBrowserSessionGuards() {
  initWebviewGuard()
  blockOriginHost(session.defaultSession)
  guardImageRedirects(session.defaultSession, () => ({
    page: process.env.VITE_DEV_SERVER_URL || 'app://./index.html',
    serverOrigins: [apiUrl(), WEB_BASE_URL],
  }))
  watchBrowserPasskeys(browserSession())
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

/** Deferred Chrome extension host startup; retroactively attaches any open Dock webviews. */
export function startBrowserExtensions() {
  initBrowserExtensions().catch((error: unknown) => logError('failed to start:', error))
}
