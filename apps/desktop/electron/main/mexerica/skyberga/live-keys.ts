// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Broad keyboard combos that Live may send to the admitted front window. Quick keeps its closed list.
import { isQuickInput } from './quick-input.ts'
import type { DraftCheck } from './step-draft.ts'

import type { QuickInput } from './quick-input.ts'

const MODIFIERS = new Set(['cmd', 'opt', 'ctrl', 'shift'])

/** Mirrors `LiveKeys.characters` and `LiveKeys.named` in skyberga-executor.swift. */
export const LIVE_KEYS = Object.freeze([
  'a',
  'b',
  'c',
  'd',
  'e',
  'f',
  'g',
  'h',
  'i',
  'j',
  'k',
  'l',
  'm',
  'n',
  'o',
  'p',
  'q',
  'r',
  's',
  't',
  'u',
  'v',
  'w',
  'x',
  'y',
  'z',
  '0',
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '=',
  '-',
  '[',
  ']',
  ',',
  '.',
  '/',
  'return',
  'enter',
  'tab',
  'space',
  'delete',
  'backspace',
  'forwarddelete',
  'escape',
  'home',
  'end',
  'pageup',
  'pagedown',
  'up',
  'down',
  'left',
  'right',
  ...Array.from({ length: 12 }, (_, index) => `f${index + 1}`),
])

/** Lock screen, log out and force quit stay out even in Live. Mirrors `LiveKeys.blocked`. */
export const LIVE_BLOCKED = Object.freeze([
  ['ctrl', 'cmd', 'q'],
  ['shift', 'cmd', 'q'],
  ['opt', 'shift', 'cmd', 'q'],
  ['opt', 'cmd', 'escape'],
])

export type LiveKeysInput = { action: 'live_keys'; keys: string; draft?: DraftCheck }
/** One item of the menus of the app in front, by the names on the way to it: `File > New Note`. */
export type MenuInput = { action: 'menu'; menu: string }
export type WindowInput = QuickInput | LiveKeysInput | MenuInput

export const menuPath = (menu: string) => menu.split('>').map((part) => part.trim())

export function isMenuPath(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 200) return false
  const parts = menuPath(value)

  return parts.length >= 2 && parts.length <= 4 && parts.every((part) => /^[^\p{Cc}]+$/u.test(part))
}

/** An item may paste into the window, so the rules for typed text take it as that. */
export const keyOf = (input: WindowInput) =>
  input.action === 'window_scroll' ? null : input.action === 'menu' ? 'cmd+v' : input.keys

export function isLiveShortcut(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const parts = value.split('+')
  const key = parts.at(-1) ?? ''

  if (parts.length > 5 || new Set(parts).size !== parts.length) return false
  if (!parts.slice(0, -1).every((part) => MODIFIERS.has(part))) return false
  if (!LIVE_KEYS.includes(key)) return false

  return !LIVE_BLOCKED.some(
    (combo) => combo.length === parts.length && combo.every((part) => parts.includes(part)),
  )
}

/** What the executor may receive for the front window. */
export function isWindowInput(input: WindowInput): boolean {
  if (input.action === 'menu') return isMenuPath(input.menu)

  return input.action === 'live_keys' ? isLiveShortcut(input.keys) : isQuickInput(input)
}
