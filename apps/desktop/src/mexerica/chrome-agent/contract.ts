export const CHROME_TOOLS = [
  'chrome_open',
  'chrome_list_tabs',
  'chrome_read',
  'chrome_click',
  'chrome_type',
  'chrome_press_key',
  'chrome_scroll',
  'chrome_navigate',
  'chrome_show',
  'chrome_close',
  'chrome_stop',
] as const

export type ChromeTool = (typeof CHROME_TOOLS)[number]

export const MAC_INPUT_TOOLS = ['mac_type_text', 'mac_press_key'] as const
export type MacInputTool = (typeof MAC_INPUT_TOOLS)[number]

export type ElementRef = {
  tab: string
  frame: string
  document: string
  revision: number
  ref: string
}
export type BrowserPolicy = {
  allowedOrigins: readonly string[]
  blockedOrigins: readonly string[]
  allowLocalNetwork: boolean
}

export type ChromeArguments = {
  chrome_open: { url: string }
  chrome_list_tabs: Record<string, never>
  chrome_read: { tab: string; frame?: string; limit?: number }
  chrome_click: { element: ElementRef }
  chrome_type: { element: ElementRef; text: string; replace?: boolean }
  chrome_press_key: { element: ElementRef; key: string; modifiers?: string[] }
  chrome_scroll: { tab: string; frame?: string; deltaY: number }
  chrome_navigate: { tab: string; url: string }
  chrome_show: { tab: string }
  chrome_close: { tab: string }
  chrome_stop: Record<string, never>
}

export type ChromeCommand<T extends ChromeTool = ChromeTool> = T extends ChromeTool
  ? {
      version: 1
      id: string
      connectionId: string
      session: string
      turn: string
      leaseId: string
      sequence: number
      deadline: number
      tool: T
      arguments: ChromeArguments[T]
    }
  : never

export type ChromeReply = { ok: true; data?: unknown } | { ok: false; code: string }
export type ChromeResult = ChromeReply &
  Pick<ChromeCommand, 'version' | 'id' | 'connectionId' | 'leaseId' | 'sequence'>
export type PairingInvite = { version: 1; port: number; secret: string; expiresAt: number }
export type PairResponse = {
  version: 1
  connectionId: string
  token: string
  expiresAt: number
  policy: BrowserPolicy
}
export const CONTROL_IDLE_MS = 60_000
export const DISCONNECT_MS = 15_000
export const MAX_ORIGINS = 16
export const CHROME_ERRORS: ReadonlySet<string> = new Set([
  'ACCESS_DENIED',
  'CANCELLED',
  'FRAME_UNAVAILABLE',
  'PROFILE_BUSY',
  'COMMAND_IN_PROGRESS',
  'STALE_ELEMENT',
  'SENSITIVE_FIELD',
  'TAB_UNAVAILABLE',
  'DOCUMENT_UNAVAILABLE',
  'UNSUPPORTED_KEY',
  'FOCUS_REQUIRED',
  'UNAVAILABLE',
])
