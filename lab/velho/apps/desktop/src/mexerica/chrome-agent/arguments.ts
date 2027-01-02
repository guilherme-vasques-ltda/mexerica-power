import { CHROME_TOOLS, MAC_INPUT_TOOLS } from './contract.ts'

import type { ChromeArguments, ChromeTool, MacInputTool } from './contract.ts'

export const isChromeTool = (tool: unknown): tool is ChromeTool =>
  CHROME_TOOLS.some((value) => value === tool)
export const isMacInputTool = (tool: unknown): tool is MacInputTool =>
  MAC_INPUT_TOOLS.some((value) => value === tool)
export const reservedNativeTool = (tool: unknown): boolean =>
  typeof tool === 'string' && /^(chrome_|mac_)/.test(tool)

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

type Check = (value: unknown) => boolean
type Shape = Record<string, readonly [Check, 'optional'?]>

function matches(value: unknown, shape: Shape): boolean {
  return (
    isRecord(value) &&
    Object.keys(value).every((key) => Object.hasOwn(shape, key)) &&
    Object.entries(shape).every(([key, [check, optional]]) =>
      Object.hasOwn(value, key) ? check(value[key]) : Boolean(optional),
    )
  )
}

const str =
  (max: number): Check =>
  (value) =>
    typeof value === 'string' && value.length > 0 && value.length <= max
const int =
  (min: number, max: number): Check =>
  (value) =>
    typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
const bool: Check = (value) => typeof value === 'boolean'

export const opaque: Check = (value) => typeof value === 'string' && /^[\w-]{1,128}$/.test(value)

export const MODIFIERS = ['command', 'control', 'option', 'shift'] as const
const modifiers: Check = (value) =>
  Array.isArray(value) &&
  value.length <= MODIFIERS.length &&
  new Set(value).size === value.length &&
  value.every((item) => MODIFIERS.some((key) => key === item))
const namedKeys = new Set([
  'enter',
  'tab',
  'escape',
  'backspace',
  'delete',
  'arrowup',
  'arrowdown',
  'arrowleft',
  'arrowright',
  'home',
  'end',
  'pageup',
  'pagedown',
  'space',
])
const printableKeys = "abcdefghijklmnopqrstuvwxyz0123456789.,/;'`=[]\\-"
const key: Check = (value) =>
  typeof value === 'string' &&
  ((value.length === 1 && printableKeys.includes(value.toLowerCase())) ||
    namedKeys.has(value.toLowerCase()) ||
    /^f(?:[1-9]|1[0-2])$/i.test(value))

const element: Check = (value) =>
  matches(value, {
    tab: [opaque],
    frame: [opaque],
    document: [opaque],
    revision: [int(0, Number.MAX_SAFE_INTEGER)],
    ref: [opaque],
  })
const tab = { tab: [opaque] } as const
const frame = { ...tab, frame: [opaque, 'optional'] } as const
const url = { url: [str(4096)] } as const
const text = { text: [str(4096)] } as const
const shortcut = { key: [key], modifiers: [modifiers, 'optional'] } as const

const chrome: Record<ChromeTool, Shape> = {
  chrome_open: url,
  chrome_list_tabs: {},
  chrome_read: { ...frame, limit: [int(1, 150), 'optional'] },
  chrome_click: { element: [element] },
  chrome_type: { element: [element], ...text, replace: [bool, 'optional'] },
  chrome_press_key: { element: [element], ...shortcut },
  chrome_scroll: { ...frame, deltaY: [int(-3000, 3000)] },
  chrome_navigate: { ...tab, ...url },
  chrome_show: tab,
  chrome_close: tab,
  chrome_stop: {},
}

export function validChromeArgs<T extends ChromeTool>(
  tool: T,
  raw: unknown,
): raw is ChromeArguments[T] {
  return matches(raw, chrome[tool])
}

export type MacInputArgs = {
  pid?: number
  window_id?: number
  background?: boolean
  restoreFocus?: boolean
  allowForegroundFallback?: boolean
  text?: string
  key?: string
  modifiers?: string[]
}

const macTarget = {
  pid: [int(1, 0x7fffffff), 'optional'],
  window_id: [int(1, 0xffffffff), 'optional'],
  background: [bool, 'optional'],
  restoreFocus: [bool, 'optional'],
  allowForegroundFallback: [bool, 'optional'],
} as const

export function validMacArgs(tool: MacInputTool, raw: unknown): raw is MacInputArgs {
  return (
    matches(raw, { ...macTarget, ...(tool === 'mac_type_text' ? text : shortcut) }) &&
    isRecord(raw) &&
    (raw.pid !== undefined || (raw.window_id === undefined && raw.background !== true))
  )
}
