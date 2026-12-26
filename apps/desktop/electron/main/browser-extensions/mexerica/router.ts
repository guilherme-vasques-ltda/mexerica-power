// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { ExtensionManifest } from '../warnings.ts'
import type { ElectronChromeExtensions } from 'electron-chrome-extensions'

/** API namespaces the package serves to every extension; Chrome requires these permissions. */
const GATED: Record<string, string | undefined> = {
  cookies: 'cookies',
  webNavigation: 'webNavigation',
  notifications: 'notifications',
  contextMenus: 'contextMenus',
}

type Router = {
  handlers: Map<string, { permission?: string; allowRemote?: boolean }>
  handle: (name: string, callback: unknown, options: { permission: string }) => void
  addListener: (listener: unknown, extensionId: string, eventName: string) => unknown
}
export type BrowserActionApi = {
  getState: () => {
    actions: {
      id: string
      text?: string
      color?: string
      tabs: Record<string, { text?: string; color?: string } | undefined>
    }[]
  }
  activateClick: (details: {
    extensionId: string
    tabId: number
    anchorRect: { x: number; y: number; width: number; height: number }
  }) => void
  observers: Set<unknown>
}

/** The package's private parts this file relies on, checked so a version bump fails loudly. */
export function extensionRouter(extensions: ElectronChromeExtensions, browser: Electron.Session) {
  const inner = extensions as unknown as {
    ctx?: { router?: Router }
    api?: { browserAction?: BrowserActionApi }
  }
  const router = inner.ctx?.router
  const action = inner.api?.browserAction

  if (
    !(router?.handlers instanceof Map) ||
    typeof router.handle !== 'function' ||
    typeof router.addListener !== 'function' ||
    typeof action?.getState !== 'function' ||
    typeof action.activateClick !== 'function' ||
    !(action.observers instanceof Set)
  )
    throw new Error('electron-chrome-extensions changed its internals; check host.ts')

  gateApis(router, browser)

  return { router, action }
}

function hasPermission(browser: Electron.Session, extensionId: string, name: string) {
  const permission = GATED[name.split('.')[0]]
  const manifest = browser.extensions.getExtension(extensionId)?.manifest as
    ExtensionManifest | undefined

  return !permission || (manifest?.permissions ?? []).includes(permission)
}

/**
 * Chrome requires a permission for these namespaces; the package does not
 * check it. Its native messaging is replaced by ./native-messaging.ts.
 */
function gateApis(router: Router, browser: Electron.Session) {
  for (const [name, handler] of router.handlers) {
    const permission = GATED[name.split('.')[0]]

    // Toolbar actions go directly through this session's host, never a remote partition.
    handler.allowRemote = false
    if (permission) handler.permission = permission
    if (/^runtime\.\w*Native/.test(name)) router.handlers.delete(name)
  }
  const addListener = router.addListener.bind(router)

  router.addListener = (listener, extensionId, eventName) =>
    hasPermission(browser, extensionId, eventName)
      ? addListener(listener, extensionId, eventName)
      : undefined
}
