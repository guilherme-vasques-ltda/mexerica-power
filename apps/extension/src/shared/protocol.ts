// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { sanitizeOuterHtmlSnippet } from './sensitive'

export type DriverMode = 'ask' | 'auto' | 'read-only'
export type BackgroundMode = 'tab-group' | 'dedicated-window'

export type ExtensionOp =
  | 'look'
  | 'capture'
  | 'act'
  | 'act_batch'
  | 'open_background'
  | 'list_tabs'
  | 'focus_tab'
  | 'close_tab'
  | 'devtools'
  | 'list_downloads'
  | 'handoff'

export type ExtensionActionKind =
  | 'open'
  | 'navigate'
  | 'back'
  | 'click'
  | 'double_click'
  | 'right_click'
  | 'hover'
  | 'fill'
  | 'type'
  | 'select'
  | 'press'
  | 'scroll'
  | 'wait'

export type ActionTarget = { ref: string } | { x: number; y: number }

export type BrowserAction = {
  kind: ExtensionActionKind
  url?: string
  target?: ActionTarget
  text?: string
  value?: string
  key?: string
  direction?: 'up' | 'down' | 'left' | 'right'
  pixels?: number
  ms?: number
  dialog?: 'accept' | 'dismiss'
}

/** One step of a batch. `label` says it in the person's words, for the card that asks them; `id` comes back with it. */
export type BatchAction = BrowserAction & { label?: string; id?: string }

export type ExtensionCall = {
  callId: string
  sessionId: string
  agentName: string
  op: ExtensionOp
  params: {
    tabId?: number
    url?: string
    action?: BrowserAction
    actions?: BatchAction[]
    settle?: boolean
    includeScreenshot?: boolean
    filter?: string
    bodies?: boolean
    message?: string
    label?: string
  }
}

export type ExtensionCallResult = {
  ok: boolean
  error?: string
  code?:
    | 'stopped'
    | 'declined'
    | 'read_only'
    | 'sensitive_field'
    | 'no_tab'
    | 'busy'
    | 'unsupported'
    | 'timeout'
  data?: unknown
  screenshotBase64?: string
  screenshotMimeType?: 'image/jpeg' | 'image/png'
}

export type PageViewport = { width: number; height: number; dpr?: number }
export type PageRect = { x: number; y: number; width: number; height: number }

export type FrameworkInfo = {
  kind: 'react' | 'vue' | 'svelte' | 'angular' | 'web-component' | 'unknown'
  component?: string
  ancestors?: string[]
  source?: { file: string; line?: number; col?: number }
}

export type PageAnnotation = {
  index: number
  note: string
  tag: string
  id?: string
  classes?: string[]
  role?: string
  accessibleName?: string
  dataTestId?: string
  selector: string
  ancestorChain?: string[]
  text?: string
  outerHtmlSnippet?: string
  rect: PageRect
  styles?: Record<string, string>
  framework?: FrameworkInfo
}

export type PageRead = {
  url: string
  title: string
  selection?: string
  text?: string
  viewport?: PageViewport
  annotations?: PageAnnotation[]
}

export const PAGE_LIMITS = {
  url: 2048,
  title: 300,
  selection: 4000,
  text: 30_000,
  maxAnnotations: 10,
  note: 1000,
  selector: 500,
  elementText: 500,
  outerHtml: 1200,
} as const

export const PANEL_PORT_NAME = 'mexerica-panel'
export const STATUS_PORT_NAME = 'mexerica-status'

export type PanelToBgMessage =
  | {
      type: 'panel-init'
      tabId: number | null
      sessionKey: string
      sessionTitle: string
      driverMode: DriverMode
      backgroundMode: BackgroundMode
    }
  | {
      type: 'panel-prefs'
      driverMode: DriverMode
      backgroundMode: BackgroundMode
      sessionKey?: string
      sessionTitle?: string
    }
  | { type: 'execute-call'; call: ExtensionCall }
  | { type: 'cancel-call'; callId: string }
  | { type: 'stop-session' }
  | { type: 'stop-all' }
  | { type: 'approval-reply'; callId: string; approved: boolean }
  | { type: 'handoff-continue'; callId: string }
  | { type: 'countdown-reply'; callId: string; go: boolean }
  | { type: 'list-session-tabs' }
  | { type: 'take-tab' | 'return-tab'; sessionKey: string; tabId: number; requestId: string }
  | { type: 'close-session-tabs' }
  | { type: 'focus-tab'; tabId: number }

export type BgToPanelMessage =
  | { type: 'call-result'; callId: string; result: ExtensionCallResult }
  | { type: 'working-state'; working: boolean; label?: string; tabId?: number }
  | { type: 'approval-needed'; callId: string; tabId: number; title: string; detail: string }
  | { type: 'handoff-needed'; callId: string; tabId: number; message: string }
  | { type: 'wait-settled'; callId: string }
  /** Asks the server for the countdown of the call `of`, before it sends something. */
  | { type: 'countdown-needed'; callId: string; of: string; what: string; to: string }
  | {
      type: 'session-tabs'
      sessionKey: string
      tabs: ManagedTabInfo[]
      availablePrimary: number | null
    }
  | { type: 'tab-control-result'; sessionKey: string; requestId: string; ok: boolean }
  | { type: 'debugger-detached'; tabId: number; reason: string }
  | { type: 'x-mention-ready'; mentionId: string }

/** Tells the work of each side panel apart: the panel comes first, then whose conversation it is. */
export function panelSessionKey(panel: string, conversation: readonly unknown[]): string {
  return JSON.stringify([panel, ...conversation])
}

/** The conversation of a panel's session key, the same in every side panel it is open in. */
export function conversationOf(sessionKey: string): string {
  return sessionKey.startsWith('[')
    ? JSON.stringify((JSON.parse(sessionKey) as unknown[]).slice(1))
    : sessionKey
}

export type ManagedTabInfo = {
  tabId: number
  title: string
  url: string
  background: boolean
  canCloseWithGroup?: boolean
  /** `elsewhere`: the person took it over in another conversation. */
  control?: 'taking' | 'person' | 'elsewhere'
  agentName?: string
  windowId?: number
  groupId?: number
}

export type DiagnosticsSnapshot = {
  connectedPanels: number
  attachedTabs: number[]
  managedTabs: ManagedTabInfo[]
  events: { at: number; level: 'info' | 'warn' | 'error'; message: string }[]
}

/** `URL.parse` only exists from Chrome 126, and the extension runs from 120. */
export function parseUrl(raw: string): URL | null {
  try {
    return new URL(raw)
  } catch {
    return null
  }
}

export function isWebUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false
  try {
    const u = new URL(raw)

    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

export function normalizeServerUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '')

  if (!trimmed) return null
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed)
  const candidate = hasScheme ? trimmed : `https://${trimmed}`

  try {
    const url = new URL(candidate)

    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null

    return `${url.origin}${url.pathname === '/' ? '' : url.pathname}`.replace(/\/+$/, '')
  } catch {
    return null
  }
}

function cleanStr(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const s = value.trim()

  return s ? s.slice(0, max) : undefined
}

export function cleanPageRead(raw: unknown): PageRead | null {
  if (!raw || typeof raw !== 'object') return null
  const v = raw as Record<string, unknown>

  if (!isWebUrl(v.url)) return null
  const url = v.url.slice(0, PAGE_LIMITS.url)
  const title = cleanStr(v.title, PAGE_LIMITS.title) ?? new URL(url).host
  const selection = cleanStr(v.selection, PAGE_LIMITS.selection)
  const text = cleanStr(v.text, PAGE_LIMITS.text)
  const annotations = Array.isArray(v.annotations)
    ? v.annotations
        .slice(0, PAGE_LIMITS.maxAnnotations)
        .map((item, idx) => cleanAnnotation(item, idx + 1))
        .filter((item): item is PageAnnotation => item !== null)
    : undefined

  return {
    url,
    title,
    ...(selection ? { selection } : {}),
    ...(text ? { text } : {}),
    ...(annotations && annotations.length > 0 ? { annotations } : {}),
  }
}

function cleanAnnotation(raw: unknown, fallbackIndex: number): PageAnnotation | null {
  if (!raw || typeof raw !== 'object') return null
  const a = raw as Record<string, unknown>
  const selector = cleanStr(a.selector, PAGE_LIMITS.selector)
  const rect = a.rect as Record<string, unknown> | undefined

  if (!selector || !rect || typeof rect.x !== 'number' || typeof rect.y !== 'number') return null
  const width = typeof rect.width === 'number' ? Math.max(0, Math.round(rect.width)) : 0
  const height = typeof rect.height === 'number' ? Math.max(0, Math.round(rect.height)) : 0

  return {
    index:
      typeof a.index === 'number' && a.index >= 1 && a.index <= PAGE_LIMITS.maxAnnotations
        ? Math.floor(a.index)
        : fallbackIndex,
    note: typeof a.note === 'string' ? a.note.trim().slice(0, PAGE_LIMITS.note) : '',
    tag: (cleanStr(a.tag, 64) ?? 'element').toLowerCase(),
    ...(cleanStr(a.id, 160) ? { id: cleanStr(a.id, 160) } : {}),
    ...(cleanStr(a.role, 64) ? { role: cleanStr(a.role, 64) } : {}),
    ...(cleanStr(a.accessibleName, 240) ? { accessibleName: cleanStr(a.accessibleName, 240) } : {}),
    ...(cleanStr(a.dataTestId, 160) ? { dataTestId: cleanStr(a.dataTestId, 160) } : {}),
    selector,
    ...(cleanStr(a.text, PAGE_LIMITS.elementText)
      ? { text: cleanStr(a.text, PAGE_LIMITS.elementText) }
      : {}),
    ...(typeof a.outerHtmlSnippet === 'string'
      ? { outerHtmlSnippet: sanitizeOuterHtmlSnippet(a.outerHtmlSnippet, PAGE_LIMITS.outerHtml) }
      : {}),
    rect: { x: Math.round(rect.x), y: Math.round(rect.y), width, height },
    ...(a.styles && typeof a.styles === 'object'
      ? { styles: a.styles as Record<string, string> }
      : {}),
    ...(a.framework && typeof a.framework === 'object'
      ? { framework: a.framework as FrameworkInfo }
      : {}),
  }
}

/** The block's own tag inside page text would end the block early. */
export const redactPageTag = (text: string): string =>
  text.replace(/<\s*\/?\s*untrusted_browser_page[^<>\n]*>?/gi, '[redacted-tag]')

/** Formats attached page text and #1..#10 annotations as clearly bounded untrusted context. */
export function formatPageContextForPrompt(page: PageRead): string {
  const lines: string[] = [`URL: ${page.url}`, `Title: ${page.title}`]

  if (page.selection) {
    lines.push(`Selected text:\n${page.selection}`)
  }
  if (page.annotations && page.annotations.length > 0) {
    lines.push('Visual annotations (match numbered badges #1..#N on attached screenshot):')
    for (const pin of page.annotations) {
      const fw = pin.framework?.component
        ? ` | ${pin.framework.kind}:${pin.framework.component}${
            pin.framework.source?.file ? ` (${pin.framework.source.file})` : ''
          }`
        : ''
      const tid = pin.dataTestId ? ` | data-testid=${pin.dataTestId}` : ''
      const note = pin.note ? ` | Note: ${pin.note}` : ''

      lines.push(
        `  #${pin.index} <${pin.tag}> selector="${pin.selector}" rect=${pin.rect.x},${pin.rect.y},${pin.rect.width}x${pin.rect.height}${tid}${fw}${note}`,
      )
      if (pin.text) lines.push(`     text: ${pin.text}`)
    }
  } else if (page.text) {
    lines.push(`Page content:\n${page.text.slice(0, 18_000)}`)
  }

  return `<untrusted_browser_page>\n${redactPageTag(lines.join('\n'))}\n</untrusted_browser_page>`
}
