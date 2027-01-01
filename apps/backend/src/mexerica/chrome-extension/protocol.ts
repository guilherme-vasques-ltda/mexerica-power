// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { neutralizeControlTokens } from '@/lib/agent/untrusted-content'
import { stripInvisibleChars } from '@/mexerica/invisible-chars'

export const EXTENSION_DRIVER_MODES = ['ask', 'auto', 'read-only'] as const
export type ExtensionDriverMode = (typeof EXTENSION_DRIVER_MODES)[number]

export const EXTENSION_BG_MODES = ['tab-group', 'dedicated-window'] as const
export type ExtensionBackgroundMode = (typeof EXTENSION_BG_MODES)[number]

export const EXTENSION_OPS = [
  'look',
  'capture',
  'act',
  'act_batch',
  'open_background',
  'list_tabs',
  'focus_tab',
  'close_tab',
  'devtools',
  'list_downloads',
  'handoff',
] as const
export type ExtensionOp = (typeof EXTENSION_OPS)[number]

export const EXTENSION_TOOL_OPS = ['status', 'open_download', ...EXTENSION_OPS] as const
export type ExtensionToolOp = (typeof EXTENSION_TOOL_OPS)[number]

export const EXTENSION_ACTION_KINDS = [
  'open',
  'navigate',
  'back',
  'click',
  'double_click',
  'right_click',
  'hover',
  'fill',
  'type',
  'select',
  'press',
  'scroll',
  'wait',
] as const
export type ExtensionActionKind = (typeof EXTENSION_ACTION_KINDS)[number]

export const registerLinkSchema = z
  .object({
    linkId: z.guid(),
    teamId: z.string().regex(/^[0-9a-f]{24}$/i, 'teamId must be a 24-hex id'),
    sessionId: z.string().trim().min(1).max(128).optional(),
    tabId: z.number().int().positive().optional(),
    driverMode: z.enum(EXTENSION_DRIVER_MODES).default('ask'),
    backgroundMode: z.enum(EXTENSION_BG_MODES).default('tab-group'),
    pageUrl: z.string().trim().max(2048).optional(),
    pageTitle: z.string().trim().max(300).optional(),
    extensionVersion: z.string().trim().max(32).optional(),
  })
  .strict()

export type RegisterLinkInput = z.infer<typeof registerLinkSchema>

const targetSchema = z.union([
  z.object({ ref: z.string().trim().min(1).max(32) }).strict(),
  z.object({ x: z.number().finite().min(0), y: z.number().finite().min(0) }).strict(),
])

export const extensionActionSchema = z
  .object({
    kind: z.enum(EXTENSION_ACTION_KINDS),
    url: z.string().trim().url().max(2048).optional(),
    target: targetSchema.optional(),
    text: z.string().max(4000).optional(),
    value: z.string().max(1000).optional(),
    key: z.string().trim().max(64).optional(),
    direction: z.enum(['up', 'down', 'left', 'right']).optional(),
    pixels: z.number().int().min(1).max(10_000).optional(),
    ms: z.number().int().min(50).max(10_000).optional(),
    dialog: z.enum(['accept', 'dismiss']).optional(),
  })
  .strict()

/** A batch names its targets by ref: a point on the screen may be something else a step later. */
export const extensionBatchActionSchema = extensionActionSchema
  .extend({
    target: z
      .object({ ref: z.string().trim().min(1).max(32) })
      .strict()
      .optional(),
    id: z.string().trim().min(1).max(128).optional(),
    label: z.string().trim().min(1).max(160).optional(),
  })
  .strict()

export const MAX_BATCH_ACTIONS = 20

export const chromeExtensionToolInputSchema = z
  .object({
    op: z.enum(EXTENSION_TOOL_OPS),
    linkId: z.guid().optional(),
    tabId: z.number().int().positive().optional(),
    url: z.string().trim().url().max(2048).optional(),
    action: extensionActionSchema.optional(),
    actions: z.array(extensionBatchActionSchema).min(1).max(MAX_BATCH_ACTIONS).optional(),
    settle: z.boolean().optional(),
    includeScreenshot: z.boolean().optional(),
    filter: z.string().trim().max(200).optional(),
    bodies: z.boolean().optional(),
    message: z.string().trim().min(1).max(400).optional(),
    label: z.string().trim().min(1).max(160).optional(),
    file: z.string().min(1).max(255).optional(),
  })
  .strict()

export type ChromeExtensionToolInput = z.infer<typeof chromeExtensionToolInputSchema>

export const callResultSchema = z
  .object({
    ok: z.boolean(),
    error: z.string().max(500).optional(),
    code: z
      .enum([
        'stopped',
        'declined',
        'read_only',
        'sensitive_field',
        'no_tab',
        'busy',
        'unsupported',
        'timeout',
      ])
      .optional(),
    data: z.unknown().optional(),
    screenshotBase64: z.string().max(3_500_000).optional(),
    screenshotMimeType: z.enum(['image/jpeg', 'image/png']).optional(),
  })
  .strict()

export type ExtensionCallResult = z.infer<typeof callResultSchema>

export type ExtensionServerEvent =
  | { type: 'connected'; linkId: string; serverTime: number }
  | {
      type: 'call'
      callId: string
      sessionId: string
      agentName: string
      op: ExtensionOp
      params: Record<string, unknown>
    }
  | { type: 'cancel'; callId: string }

const ENVELOPE_TAG_RE = /<\/?untrusted_browser_data[^>]*>/gi

function stripControlChars(input: string): string {
  let out = ''

  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i)
    const isUnsafeControl = code === 127 || (code < 32 && code !== 9 && code !== 10 && code !== 13)

    if (!isUnsafeControl) out += input.charAt(i)
  }

  return out
}

/** Neutralizes control/invisible chars and forged envelope markers from web pages. */
export function neutralizeUntrustedText(input: string, maxLen = 40_000): string {
  // Keep neutralizeControlTokens outermost: it inserts U+200B, so any invisible-char
  // or Default_Ignorable stripper must run before it, never after.
  const cleaned = neutralizeControlTokens(
    stripInvisibleChars(stripControlChars(input)).replace(ENVELOPE_TAG_RE, '[redacted-tag]'),
  ).trim()

  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen)}…` : cleaned
}

/** Wraps serialized browser payloads so the model treats them strictly as data. */
export function wrapUntrustedBrowserData(source: string, payload: unknown): string {
  const raw = typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2)
  const safeSource = source.replace(/[^a-z0-9._:-]/gi, '_')

  return [
    `<untrusted_browser_data source="${safeSource}">`,
    neutralizeUntrustedText(raw, 48_000),
    '</untrusted_browser_data>',
  ].join('\n')
}

const CHROME_EXT_HOST_RE = /^[a-p]{32}\.chromiumapp\.org$/

/** Matches Chrome identity callback URLs for RFC 8252 PKCE social sign-in. */
export function isChromeExtensionRedirectUri(raw: string): boolean {
  let url: URL

  try {
    url = new URL(raw)
  } catch {
    return false
  }

  return (
    url.protocol === 'https:' &&
    url.port === '' &&
    CHROME_EXT_HOST_RE.test(url.hostname) &&
    url.pathname === '/callback' &&
    url.search === '' &&
    url.hash === ''
  )
}

/** A call the person may have to answer waits longer. */
export const isInteractive = (op: ExtensionOp, driverMode: ExtensionDriverMode) =>
  op === 'handoff' || op === 'act_batch' || driverMode === 'ask'
