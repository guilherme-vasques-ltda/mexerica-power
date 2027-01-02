type ChromeEvent<A extends unknown[]> = { addListener: (handler: (...args: A) => void) => void }

export type Tab = {
  id?: number
  active?: boolean
  windowId: number
  groupId: number
  incognito: boolean
  status?: string
  pendingUrl?: string
}

export type Frame = {
  tabId?: number
  frameId: number
  parentFrameId: number
  documentId: string
  parentDocumentId?: string
  documentLifecycle: string
  url: string
  errorOccurred?: boolean
}

export type Sender = { id?: string; url?: string; documentId?: string; tab?: Tab; frameId?: number }

type Storage = {
  get: (keys: string[]) => Promise<Record<string, unknown>>
  set: (items: Record<string, unknown>) => Promise<void>
  remove: (keys: string[]) => Promise<void>
}

type Api = {
  dom?: { openOrClosedShadowRoot: (element: HTMLElement) => ShadowRoot | null }
  runtime: {
    id: string
    getURL: (path: string) => string
    sendMessage: (message: unknown) => Promise<unknown>
    onMessage: ChromeEvent<[unknown, Sender, (response: unknown) => void]>
    onStartup: ChromeEvent<[]>
  }
  storage: {
    local: Storage & {
      setAccessLevel: (options: { accessLevel: 'TRUSTED_CONTEXTS' }) => Promise<void>
    }
    session: Storage & {
      setAccessLevel: (options: { accessLevel: 'TRUSTED_CONTEXTS' }) => Promise<void>
    }
  }
  permissions: {
    contains: (options: { origins: string[] }) => Promise<boolean>
    request: (options: { origins: string[] }) => Promise<boolean>
    onRemoved: ChromeEvent<[]>
  }
  windows: {
    getLastFocused: (options: {
      windowTypes: ['normal']
    }) => Promise<{ id?: number; incognito: boolean; focused?: boolean }>
    update: (windowId: number, update: { focused: boolean }) => Promise<unknown>
    onFocusChanged: ChromeEvent<[number]>
  }
  tabs: {
    create: (options: { windowId: number; active: false; url: string }) => Promise<Tab>
    get: (tabId: number) => Promise<Tab>
    query: (options: { windowId: number; active: true }) => Promise<Tab[]>
    group: (options: { tabIds: number[]; groupId?: number }) => Promise<number>
    update: (tabId: number, update: { active?: boolean; url?: string }) => Promise<Tab>
    remove: (tabId: number) => Promise<void>
    sendMessage: (
      tabId: number,
      message: unknown,
      options: { documentId: string },
    ) => Promise<unknown>
    onUpdated: ChromeEvent<[number, { groupId?: number; status?: string }, Tab]>
    onActivated: ChromeEvent<[{ tabId: number; windowId: number }]>
    onDetached: ChromeEvent<[number]>
    onRemoved: ChromeEvent<[number]>
    onReplaced: ChromeEvent<[number, number]>
  }
  tabGroups: {
    update: (id: number, options: { title: string; color: 'orange' }) => Promise<unknown>
  }
  scripting: {
    executeScript: (options: {
      target: { tabId: number; documentIds: string[] }
      files: string[]
      world: 'ISOLATED'
    }) => Promise<{ documentId: string }[]>
  }
  webNavigation: {
    getAllFrames: (options: { tabId: number }) => Promise<Frame[] | null>
    onBeforeNavigate: ChromeEvent<[Frame]>
    onCommitted: ChromeEvent<[Frame]>
    onHistoryStateUpdated: ChromeEvent<[Frame]>
    onReferenceFragmentUpdated: ChromeEvent<[Frame]>
  }
  alarms: {
    create: (name: string, options: { periodInMinutes: number }) => Promise<void>
    clear: (name: string) => Promise<boolean>
    onAlarm: ChromeEvent<[{ name: string }]>
  }
}

export const chrome = (globalThis as typeof globalThis & { chrome: Api }).chrome
