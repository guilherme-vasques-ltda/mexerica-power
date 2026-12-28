// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The browser toolbar's view of the extensions, and its actions.
import path from 'node:path'

import { nativeImage, session, webContents } from 'electron'

import { extensionHost } from './host.ts'
import { logError } from './log.ts'
import { isExtensionId } from './store.ts'

import { access } from './warnings.ts'

import type { BrowserExtensionItem } from '../../../shared/mexerica/browser-extension-types.ts'
import type { ExtensionManifest } from './warnings.ts'
import type { IpcMainInvokeEvent } from 'electron'

type Icons = Record<string, string | undefined>

/** The extension's toolbar icon, else its largest icon up to 64 px, as a data URL. */
function iconOf(extension: Electron.Extension): string | null {
  const manifest = extension.manifest as {
    icons?: Icons
    action?: { default_icon?: string | Icons }
    browser_action?: { default_icon?: string | Icons }
  }
  const declared = manifest.action?.default_icon ?? manifest.browser_action?.default_icon
  const icons: Icons =
    typeof declared === 'string' ? { '32': declared } : { ...manifest.icons, ...declared }
  const sizes = Object.keys(icons)
    .map(Number)
    .filter((size) => size > 0)
    .sort((a, b) => a - b)
  const size = sizes.findLast((n) => n <= 64) ?? sizes.at(0)
  const file = size === undefined ? undefined : icons[String(size)]

  if (!file) return null
  const resolved = path.resolve(extension.path, file.replace(/^\//, ''))

  if (!resolved.startsWith(extension.path + path.sep)) return null
  const image = nativeImage.createFromPath(resolved)

  return image.isEmpty() ? null : image.toDataURL()
}

function list({ tab, host }: NonNullable<ReturnType<typeof target>>): BrowserExtensionItem[] {
  const state = host.action.getState()
  const { pinned, inactive } = host.manager
  const loaded = tab.session.extensions
    .getAllExtensions()
    .map((extension): BrowserExtensionItem => {
      const action = state.actions.find((candidate) => candidate.id === extension.id)
      const forTab = action?.tabs[String(tab.id)]
      const text = forTab?.text ?? action?.text ?? ''

      return {
        id: extension.id,
        name: extension.name,
        version: extension.version,
        sites: [...access(extension.manifest as ExtensionManifest).hosts],
        icon: iconOf(extension),
        pinned: pinned.has(extension.id),
        badge: text ? { text, color: forTab?.color ?? action?.color ?? null } : null,
        error: null,
      }
    })
  const turnedOff = [...inactive].map(([id, details]): BrowserExtensionItem => ({
    id,
    ...details,
    disabled: true,
    icon: null,
    pinned: false,
    badge: null,
  }))

  return [...loaded, ...turnedOff].sort((a, b) => a.name.localeCompare(b.name))
}

/** Only the embedding app frame can act on its own live webview. Never guess the profile. */
function target(event: IpcMainInvokeEvent, id: unknown) {
  if (
    !event.senderFrame ||
    event.senderFrame !== event.sender.mainFrame ||
    event.sender.session !== session.defaultSession ||
    typeof id !== 'number' ||
    !Number.isSafeInteger(id)
  )
    return null
  const tab = webContents.fromId(id)

  if (
    !tab ||
    tab.isDestroyed() ||
    tab.getType() !== 'webview' ||
    tab.hostWebContents !== event.sender
  )
    return null
  const host = extensionHost(tab.session)

  return host ? { tab, host } : null
}

function manager(event: IpcMainInvokeEvent, tabId: unknown) {
  const selected = target(event, tabId)

  if (!selected) throw new Error('Browser extensions are unavailable')

  return selected.host.manager
}

const finite = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : 0)

function extensionId(id: unknown) {
  if (!isExtensionId(id)) throw new TypeError('Not an extension ID')

  return id
}

export const browserExtensionChannels = {
  'browser-extensions:list': (event: IpcMainInvokeEvent, tabId: unknown) => {
    const selected = target(event, tabId)

    return selected ? list(selected) : null
  },
  'browser-extensions:add': (event: IpcMainInvokeEvent, id: unknown, tabId: unknown) =>
    manager(event, tabId).install(extensionId(id)),
  'browser-extensions:remove': (event: IpcMainInvokeEvent, id: unknown, tabId: unknown) =>
    manager(event, tabId).remove(extensionId(id)),
  'browser-extensions:pin': (
    event: IpcMainInvokeEvent,
    id: unknown,
    pin: unknown,
    tabId: unknown,
  ) => manager(event, tabId).setPinned(extensionId(id), pin === true),
  'browser-extensions:enabled': (
    event: IpcMainInvokeEvent,
    id: unknown,
    enabled: unknown,
    tabId: unknown,
  ) => manager(event, tabId).setEnabled(extensionId(id), enabled === true),
  /** Opens the extension's popup under its toolbar button, or sends it the click. */
  'browser-extensions:activate': (
    event: IpcMainInvokeEvent,
    id: unknown,
    tabId: unknown,
    anchor: unknown,
  ) => {
    const selected = target(event, tabId)

    if (!selected || !selected.tab.session.extensions.getExtension(extensionId(id))) return
    const { tab, host } = selected
    const { x, y, width, height } = (anchor ?? {}) as Record<string, unknown>

    host.extensions.selectTab(tab)
    try {
      host.action.activateClick({
        extensionId: extensionId(id),
        tabId: tab.id,
        anchorRect: { x: finite(x), y: finite(y), width: finite(width), height: finite(height) },
      })
    } catch (error) {
      logError(`${String(id)} not opened:`, error)
      throw error
    }
  },
  /** The tab the user is looking at, so extensions see the right active tab. */
  'browser-extensions:select-tab': (event: IpcMainInvokeEvent, tabId: unknown) => {
    const selected = target(event, tabId)

    if (selected) selected.host.extensions.selectTab(selected.tab)
  },
}
