// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Broad keyboard combos that Live may send to the admitted front window. Quick keeps its closed list.
import { isQuickInput } from './quick-input.ts'
import { isSeenInput } from './seen/seen-input.ts'
import type { DraftCheck } from './step-draft.ts'
import type { Part } from './field-reader.ts'

import type { QuickInput } from './quick-input.ts'
import type { SeenInput } from './seen/seen-input.ts'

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
export type MenuInput = { action: 'menu'; menu: string; marked?: true }
/** Text for the field where Finder edits a name: written into that control, never as keys. */
export type NameInput = { action: 'name_text'; text: string }
/** What a field said before, written over what was just selected in it. Only "undo" asks for it. */
export type PutBackInput = { action: 'put_back'; text: string; chosen: Part }
export type WindowInput = QuickInput | LiveKeysInput | MenuInput | NameInput | SeenInput

/**
 * What a name field takes: erasing, moving the cursor, selecting all and Return or Escape. Never a
 * combination Finder could act on a file with. Mirrors `NameKeys` in skyberga-executor.swift.
 */
export function fitsNameField(keys: string) {
  const parts = keys.split('+')
  const key = parts.pop() ?? ''
  const only = (...allowed: string[]) => parts.every((part) => allowed.includes(part))

  if (/^(?:delete|backspace|forwarddelete)$/.test(key))
    return parts.length <= 1 && only('cmd', 'opt', 'shift')
  if (key === 'left' || key === 'right') return only('cmd', 'opt', 'shift')
  if (/^(?:up|down|home|end)$/.test(key)) return only('shift')
  if (key === 'a') return parts.join() === 'cmd'

  return /^(?:return|enter|escape)$/.test(key) && !parts.length
}

/**
 * Keys that only move the cursor, select or erase in a text. What sends, pastes or may delete
 * something else is not here.
 */
export const movesCursor = (keys: string) =>
  /^(?:(?:cmd|opt|shift)\+)*(?:left|right|up|down|home|end|pageup|pagedown)$/.test(keys) ||
  /^(?:cmd\+a|(?:opt\+)?(?:delete|backspace|forwarddelete))$/.test(keys)

/** Keys that only take the focus to another control. */
export const movesFocus = (keys: string) => /^(?:shift\+)?tab$/.test(keys)

export const fitsNameInput = (input: WindowInput) =>
  input.action === 'name_text' || (input.action === 'live_keys' && fitsNameField(input.keys))

export const menuPath = (menu: string) => menu.split('>').map((part) => part.trim())

export function isMenuPath(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 200) return false
  const parts = menuPath(value)

  return parts.length >= 2 && parts.length <= 4 && parts.every((part) => /^[^\p{Cc}]+$/u.test(part))
}

/**
 * The item marked in an open menu that does not hang from the bar, as the guard names it: an empty
 * name first, then the names on the way to it. Only a key in that menu becomes one: no Bot writes it.
 */
export function isMarkedItem(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 512 || !/^ > [^\p{Cc}]+$/u.test(value))
    return false
  const parts = menuPath(value).slice(1)

  return parts.length <= 4 && parts.every(Boolean)
}

/** An item may paste into the window, so the rules for typed text take it as that. */
export const keyOf = (input: WindowInput | PutBackInput) =>
  input.action === 'window_scroll' || input.action === 'click_seen'
    ? null
    : input.action === 'menu' || input.action === 'name_text' || input.action === 'put_back'
      ? 'cmd+v'
      : input.keys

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

const KEY_NAMES = new Map([
  ['option', 'opt'],
  ['alt', 'opt'],
  ['command', 'cmd'],
  ['meta', 'cmd'],
  ['control', 'ctrl'],
  ['esc', 'escape'],
  ['arrowup', 'up'],
  ['arrowdown', 'down'],
  ['arrowleft', 'left'],
  ['arrowright', 'right'],
])

/**
 * The shortcut by the names used here: a model also writes "Option+Right" or "cmd+alt+f". Every
 * rule about what a key may do reads these names, so nothing else may reach them.
 */
export function shortcutOf(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const parts = value.split('+')
  const keys = parts
    .map((part) => {
      const name = parts.length > 1 || part.length > 1 ? part.trim().toLowerCase() : part

      return KEY_NAMES.get(name) ?? name
    })
    .join('+')

  return isLiveShortcut(keys) ? keys : null
}

/** Anything else with a text in it is refused: no step writes this way. */
export const isPutBack = (input: WindowInput | PutBackInput) =>
  input.action === 'put_back' &&
  input.text.length <= 4096 &&
  input.text.length + input.chosen.length > 0 &&
  [input.chosen.at, input.chosen.length].every((n) => Number.isSafeInteger(n) && n >= 0) &&
  /^[a-f0-9]{64}$/.test(input.chosen.whole)

/** What "undo" asks of the executor: to write, or to erase, only over what it selected. */
export const overSelected = ({ text, chosen }: PutBackInput) =>
  text
    ? ({ action: 'paste', text, chosen } as const)
    : ({ action: 'live_keys', keys: 'delete', chosen } as const)

/** What the executor may receive for the front window. */
export function isWindowInput(input: WindowInput): boolean {
  if (input.action === 'menu')
    return isMenuPath(input.menu) || (!!input.marked && isMarkedItem(input.menu))
  if (input.action === 'click_seen') return isSeenInput(input)
  if (input.action === 'name_text') return /^[^\p{Cc}]{1,255}$/u.test(input.text)

  return input.action === 'live_keys' ? isLiveShortcut(input.keys) : isQuickInput(input)
}
