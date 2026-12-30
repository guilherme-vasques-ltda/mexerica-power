// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

declare global {
  interface ChromeEvent<T extends (...args: never[]) => unknown> {
    addListener(callback: T): void
    removeListener(callback: T): void
  }

  namespace chrome {
    namespace runtime {
      interface Port {
        name: string
        sender?: MessageSender
        postMessage(message: unknown): void
        disconnect(): void
        onMessage: ChromeEvent<(message: unknown, port: Port) => void>
        onDisconnect: ChromeEvent<(port: Port) => void>
      }
      interface MessageSender {
        id?: string
        tab?: tabs.Tab
        frameId?: number
        url?: string
      }
    }
    namespace tabs {
      interface Tab {
        id?: number
        incognito?: boolean
        windowId?: number
        groupId?: number
        active?: boolean
        url?: string
        pendingUrl?: string
        title?: string
        status?: string
        favIconUrl?: string
        pinned?: boolean
      }
    }
    namespace tabGroups {
      type ColorEnum =
        'grey' | 'blue' | 'red' | 'yellow' | 'green' | 'pink' | 'purple' | 'cyan' | 'orange'
      interface TabGroup {
        id: number
        collapsed: boolean
        color: ColorEnum
        title?: string
        windowId: number
      }
    }
    namespace windows {
      interface Window {
        id?: number
        focused?: boolean
        tabs?: tabs.Tab[]
      }
    }
    namespace storage {
      interface StorageArea {
        get(keys?: string | string[] | null): Promise<Record<string, unknown>>
        set(items: Record<string, unknown>): Promise<void>
        remove(keys: string | string[]): Promise<void>
        setAccessLevel?(options: {
          accessLevel: 'TRUSTED_CONTEXTS' | 'TRUSTED_AND_UNTRUSTED_CONTEXTS'
        }): Promise<void>
      }
    }
  }

  const chrome: {
    dom: { openOrClosedShadowRoot(element: HTMLElement): ShadowRoot | null }
    runtime: {
      id: string
      lastError?: { message?: string }
      getURL(path: string): string
      getManifest(): { version: string; name: string }
      openOptionsPage(): Promise<void>
      sendMessage<T = unknown>(message: unknown): Promise<T>
      connect(info?: { name?: string }): chrome.runtime.Port
      onMessage: ChromeEvent<
        (
          message: unknown,
          sender: chrome.runtime.MessageSender,
          sendResponse: (response?: unknown) => void,
        ) => boolean | void
      >
      onConnect: ChromeEvent<(port: chrome.runtime.Port) => void>
      onInstalled: ChromeEvent<(details: { reason: string }) => void>
    }
    i18n: {
      getMessage(key: string, substitutions?: string | string[]): string
      getUILanguage(): string
    }
    action: {
      setBadgeText(details: { text: string; tabId?: number }): Promise<void>
      setBadgeBackgroundColor(details: { color: string; tabId?: number }): Promise<void>
      setTitle(details: { title: string; tabId?: number }): Promise<void>
      onClicked: ChromeEvent<(tab: chrome.tabs.Tab) => void>
    }
    sidePanel: {
      setPanelBehavior(options: { openPanelOnActionClick?: boolean }): Promise<void>
      setOptions(options: { tabId?: number; path?: string; enabled?: boolean }): Promise<void>
      open(options: { tabId?: number; windowId?: number }): Promise<void>
    }
    storage: {
      local: chrome.storage.StorageArea
      session?: chrome.storage.StorageArea
      onChanged: ChromeEvent<
        (
          changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
          areaName: string,
        ) => void
      >
    }
    tabs: {
      get(tabId: number): Promise<chrome.tabs.Tab>
      query(queryInfo: {
        active?: boolean
        currentWindow?: boolean
        windowId?: number
        groupId?: number
      }): Promise<chrome.tabs.Tab[]>
      create(createProperties: {
        url?: string
        active?: boolean
        windowId?: number
      }): Promise<chrome.tabs.Tab>
      update(
        tabId: number,
        updateProperties: { url?: string; active?: boolean },
      ): Promise<chrome.tabs.Tab>
      remove(tabIds: number | number[]): Promise<void>
      goBack(tabId: number): Promise<void>
      group(options: { tabIds: number | number[]; groupId?: number }): Promise<number>
      ungroup(tabIds: number | number[]): Promise<void>
      sendMessage<T = unknown>(tabId: number, message: unknown): Promise<T>
      captureVisibleTab(
        windowId: number | undefined,
        options: { format?: 'jpeg' | 'png'; quality?: number },
      ): Promise<string>
      onActivated: ChromeEvent<(activeInfo: { tabId: number; windowId: number }) => void>
      onCreated: ChromeEvent<(tab: chrome.tabs.Tab) => void>
      reload(tabId: number): Promise<void>
      onRemoved: ChromeEvent<(tabId: number, info?: { isWindowClosing: boolean }) => void>
      onReplaced: ChromeEvent<(addedTabId: number, removedTabId: number) => void>
      onUpdated: ChromeEvent<
        (
          tabId: number,
          changeInfo: { url?: string; status?: string; title?: string },
          tab: chrome.tabs.Tab,
        ) => void
      >
    }
    tabGroups: {
      update(
        groupId: number,
        updateProperties: {
          title?: string
          color?: chrome.tabGroups.ColorEnum
          collapsed?: boolean
        },
      ): Promise<chrome.tabGroups.TabGroup>
      get(groupId: number): Promise<chrome.tabGroups.TabGroup>
    }
    windows: {
      create(createData?: {
        url?: string | string[]
        focused?: boolean
        type?: 'normal' | 'popup'
        width?: number
        height?: number
      }): Promise<chrome.windows.Window>
      get(windowId: number, queryOptions?: { populate?: boolean }): Promise<chrome.windows.Window>
      update(windowId: number, updateInfo: { focused?: boolean }): Promise<chrome.windows.Window>
      onRemoved: ChromeEvent<(windowId: number) => void>
    }
    scripting: {
      executeScript<Args extends unknown[], Result>(injection: {
        target: { tabId: number; allFrames?: boolean; frameIds?: number[] }
        func?: (...args: Args) => Result
        args?: Args
        files?: string[]
        world?: 'ISOLATED' | 'MAIN'
        injectImmediately?: boolean
      }): Promise<{ frameId: number; result: Result }[]>
      registerContentScripts(
        scripts: {
          id: string
          matches: string[]
          js?: string[]
          runAt?: 'document_start' | 'document_end' | 'document_idle'
          persistAcrossSessions?: boolean
        }[],
      ): Promise<void>
      unregisterContentScripts(filter?: { ids?: string[] }): Promise<void>
      getRegisteredContentScripts(filter?: { ids?: string[] }): Promise<{ id: string }[]>
    }
    debugger: {
      attach(target: { tabId?: number }, requiredVersion: string): Promise<void>
      detach(target: { tabId?: number }): Promise<void>
      getTargets(): Promise<{ tabId?: number; attached: boolean }[]>
      sendCommand<T = Record<string, unknown>>(
        target: { tabId?: number },
        method: string,
        commandParams?: Record<string, unknown>,
      ): Promise<T>
      onEvent: ChromeEvent<
        (source: { tabId?: number }, method: string, params?: Record<string, unknown>) => void
      >
      onDetach: ChromeEvent<(source: { tabId?: number }, reason: string) => void>
    }
    notifications: {
      create(
        notificationId: string,
        options: {
          type: 'basic'
          iconUrl: string
          title: string
          message: string
          priority?: number
        },
      ): Promise<string>
      clear(notificationId: string): Promise<boolean>
    }
    downloads?: {
      search(query: {
        url?: string
        startedAfter?: string
        orderBy?: string[]
        limit?: number
      }): Promise<
        {
          filename: string
          state: 'in_progress' | 'interrupted' | 'complete'
          bytesReceived: number
          error?: string
        }[]
      >
    }
    permissions: {
      contains(permissions: { permissions?: string[]; origins?: string[] }): Promise<boolean>
      request(permissions: { permissions?: string[]; origins?: string[] }): Promise<boolean>
    }
    identity?: {
      getRedirectURL(path?: string): string
      launchWebAuthFlow(details: { url: string; interactive: boolean }): Promise<string | undefined>
    }
  }
}

export {}
