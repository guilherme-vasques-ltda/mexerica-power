// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { guardPermissions } from '../mexerica/browser-profiles/permissions.ts'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { app, BrowserWindow, ipcMain, session, webContents } from 'electron'

import {
  followBrowserPopupAudio,
  prepareBrowserGuestAudio,
  setBrowserPopupAudio,
} from '../mexerica/browser-audio.ts'
import {
  BROWSER_AUDIBILITY_CHANNEL,
  BROWSER_POPUP_AUDIO_CHANNEL,
  BROWSER_TAB_MUTED_PREF,
} from '../../shared/mexerica/browser-audio.ts'
import { guardBrowserDownloads } from './browser-downloads.ts'
import { isChangelogPage } from './changelog-feed.ts'
import { saveAgentDownload } from './local-runtime/agent-downloads.ts'
import { opensHiddenPopups } from './local-runtime/browser-tabs.ts'
import { openExternal } from './open-external.ts'

function isHttp(url: string) {
  return /^https?:\/\//i.test(url)
}

/** Sign-in pages that report back to their opener even when opened without window features. */
const SIGN_IN_HOSTS = ['accounts.google.com', 'appleid.apple.com', 'login.microsoftonline.com']

/**
 * A popup the page needs as a real window: one asked for with window features
 * (Google, Apple and Microsoft sign-in all do), or a known sign-in page. It
 * keeps `window.opener`, which a page loaded in place has lost.
 */
function isPopup(url: string, disposition: string) {
  if (disposition === 'new-window') return true
  const { hostname, pathname } = new URL(url)

  return (
    SIGN_IN_HOSTS.includes(hostname) || (hostname === 'github.com' && pathname.startsWith('/login'))
  )
}

/**
 * A popup sits above the window that opened it. The popup of an agent's tab the person is not
 * looking at, or of a hidden window, stays hidden instead, as a tab of its own (browser-tabs.ts),
 * until it or its tab is shown; transparent until its first paint, so it never flashes.
 */
function popupPlacement(opener: BrowserWindow | null, hidden: boolean) {
  return hidden || opener?.isVisible() === false
    ? { show: false, opacity: 0 }
    : { parent: opener ?? undefined }
}

function openExternally(url: string) {
  openExternal(url).catch((e: unknown) => {
    console.error('[open-external]', url, e)
  })
}

const isExtensionPage = (url: string) => url.startsWith('chrome-extension://')
const guarded = new WeakMap<Electron.Session, (contents: Electron.WebContents) => void>()

export function protectBrowser(
  browserSession: Electron.Session,
  allow?: Parameters<typeof guardBrowserDownloads>[2],
) {
  if (guarded.has(browserSession)) return
  guardPermissions(browserSession)
  const trackDownloads = guardBrowserDownloads(browserSession, saveAgentDownload, allow)

  // Sites that remember a trusted browser (Apple ID) bind it to the user agent, so drop the
  // app and Electron tokens that change with every release and present plain Chrome.
  browserSession.setUserAgent(
    browserSession
      .getUserAgent()
      .replace(/ ([^\s/()]+)\/\S+/g, (token, product: string) =>
        ['AppleWebKit', 'Chrome', 'Safari'].includes(product) ? token : '',
      ),
  )
  // Google sign-in also rejects a page whose `window.chrome` lacks Chrome's own members.
  browserSession.registerPreloadScript({
    id: 'nuphos-browser-chrome-object',
    type: 'frame',
    // Built next to the app's own preload in dist-electron.
    filePath: path.join(path.dirname(fileURLToPath(import.meta.url)), 'browser-preload.cjs'),
    matches: ['http://*/*', 'https://*/*'],
  })

  guarded.set(browserSession, trackDownloads)
}

export function initWebviewGuard(
  resolve?: (host: Electron.WebContents, partition: string) => Electron.Session | undefined,
) {
  const legacy = session.fromPartition('persist:browser')

  protectBrowser(legacy)
  ipcMain.on(BROWSER_POPUP_AUDIO_CHANNEL, (event, guestId: unknown, muted: unknown) => {
    if (
      event.senderFrame !== event.sender.mainFrame ||
      typeof guestId !== 'number' ||
      !Number.isSafeInteger(guestId)
    )
      return
    setBrowserPopupAudio(event.sender, webContents.fromId(guestId) ?? undefined, muted)
  })

  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event, webPreferences, params) => {
      const browserSession = resolve
        ? resolve(contents, params.partition)
        : params.partition === 'persist:browser'
          ? legacy
          : undefined
      const allowed = browserSession
        ? guarded.has(browserSession) && isHttp(params.src)
        : !params.partition && isChangelogPage(params.src)

      if (!allowed) {
        event.preventDefault()

        return
      }
      delete webPreferences.preload
      webPreferences.nodeIntegration = false
      webPreferences.nodeIntegrationInSubFrames = false
      webPreferences.contextIsolation = true
      webPreferences.sandbox = true
      webPreferences.webSecurity = true
      Reflect.deleteProperty(webPreferences, BROWSER_TAB_MUTED_PREF)
      if (browserSession)
        prepareBrowserGuestAudio(app, contents, browserSession, event, params.webpreferences)
    })

    // Session identity remains stable during redirects and failed navigation.
    const trackDownloads = guarded.get(contents.session)
    const browser = !!trackDownloads

    if (browser) trackDownloads(contents)
    if (browser && contents.getType() === 'webview') {
      contents.on('audio-state-changed', ({ audible }) => {
        const host = contents.hostWebContents

        if (host && !host.isDestroyed()) host.send(BROWSER_AUDIBILITY_CHANNEL, contents.id, audible)
      })
    }
    // Extension popups and pages are windows of their own in the user's session; Dock tabs never
    // show extension pages.
    const extensionHost = browser && contents.getType() !== 'webview'

    // Browser popups are windows in the browser session and get the same guard.
    if (contents.getType() !== 'webview' && !browser) return
    const guardNavigation = (event: Electron.Event, url: string) => {
      if (extensionHost && isExtensionPage(url)) return
      if (browser ? isHttp(url) : isChangelogPage(url)) return
      event.preventDefault()
      if (!browser) openExternally(url)
    }

    contents.setWindowOpenHandler(({ url, disposition }) => {
      // A link in an extension's page opens in a new window, as in Chrome, not over the page.
      if (
        (browser && isHttp(url) && isPopup(url, disposition)) ||
        (extensionHost &&
          isExtensionPage(contents.getURL()) &&
          (isHttp(url) || isExtensionPage(url)))
      )
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            ...popupPlacement(
              BrowserWindow.fromWebContents(contents.hostWebContents ?? contents),
              opensHiddenPopups(contents),
            ),
            autoHideMenuBar: true,
            webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
          },
        }
      if (browser && isHttp(url))
        void contents.loadURL(url).catch(() => {
          // The guest's did-fail-load event displays navigation failures.
        })
      else if (!browser) openExternally(url)

      return { action: 'deny' }
    })
    // A popup outliving its tab has no page left to sign in.
    contents.on('did-create-window', (popup) => {
      if (browser) followBrowserPopupAudio(contents, popup.webContents)
      contents.once('destroyed', () => {
        if (!popup.isDestroyed()) popup.close()
      })
    })
    contents.on('will-navigate', guardNavigation)
    contents.on('will-redirect', guardNavigation)
  })
}
