// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { AnchorRect } from './browser-extension-types.ts'

export const browserExtensionsApi = {
  browserExtensions: (tabId: number) => window.api.browserExtensions(tabId),
  browserExtensionAdd: (id: string, tabId: number) => window.api.browserExtensionAdd(id, tabId),
  browserExtensionRemove: (id: string, tabId: number) =>
    window.api.browserExtensionRemove(id, tabId),
  browserExtensionPin: (id: string, pinned: boolean, tabId: number) =>
    window.api.browserExtensionPin(id, pinned, tabId),
  browserExtensionEnabled: (id: string, enabled: boolean, tabId: number) =>
    window.api.browserExtensionEnabled(id, enabled, tabId),
  browserExtensionActivate: (id: string, tabId: number, anchor: AnchorRect) =>
    window.api.browserExtensionActivate(id, tabId, anchor),
  browserExtensionSelectTab: (tabId: number) => window.api.browserExtensionSelectTab(tabId),
  onBrowserExtensionsChanged: (callback: () => void) =>
    window.api.onBrowserExtensionsChanged(callback),
}
