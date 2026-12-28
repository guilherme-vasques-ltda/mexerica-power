// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { AnchorRect, BrowserExtensionItem } from './browser-extension-types.ts'

export type WindowBrowserExtensionsApi = {
  browserExtensions: (tabId: number) => Promise<BrowserExtensionItem[] | null>
  browserExtensionAdd: (id: string, tabId: number) => Promise<boolean>
  browserExtensionRemove: (id: string, tabId: number) => Promise<boolean>
  browserExtensionPin: (id: string, pinned: boolean, tabId: number) => Promise<void>
  browserExtensionEnabled: (id: string, enabled: boolean, tabId: number) => Promise<void>
  browserExtensionActivate: (id: string, tabId: number, anchor: AnchorRect) => Promise<void>
  browserExtensionSelectTab: (tabId: number) => Promise<void>
  onBrowserExtensionsChanged: (callback: () => void) => () => void
}
