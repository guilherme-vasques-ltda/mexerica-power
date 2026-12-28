// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Which key combinations a Skyberga shortcut may use. Pure, so the recorder and its tests share
// one rule. A combo is the app's form: `ctrl+shift` or `ctrl+shift+space`, modifiers first.
import { comboParts } from '../../lib/platform.ts'
import { pcPanel } from './pc.ts'

import { sky } from './copy.ts'

import type { SkyLanguage } from './copy.ts'

export const DEFAULT_SHORTCUTS = {
  pointAndAsk: 'ctrl+shift',
  focusHud: 'ctrl+shift+space',
} as const

export type ShortcutProblem = 'voiceover' | 'too_few' | 'reserved' | 'system' | 'duplicate'
export type ShortcutVerdict = { problem: ShortcutProblem; name?: string } | null

/** The part of a keyboard event the rules read. */
export type KeyLike = {
  key: string
  code?: string
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  metaKey: boolean
}

const MODIFIERS = ['ctrl', 'alt', 'shift', 'mod'] as const
const MODIFIER_KEYS = new Set(['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'OS'])
const RESERVED = new Set(['esc', 'capslock', 'fn'])
const NAMED: Record<string, string> = {
  ' ': 'space',
  Spacebar: 'space',
  Escape: 'esc',
  Enter: 'enter',
  Tab: 'tab',
  Backspace: 'backspace',
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  CapsLock: 'capslock',
  Fn: 'fn',
}

// What macOS and every app already answer to. A global shortcut on one of these would take it
// away from the person, so none is accepted.
const SYSTEM = new Set([
  'mod+space',
  'ctrl+space',
  'alt+mod+space',
  'ctrl+mod+space',
  'mod+tab',
  'shift+mod+tab',
  'mod+`',
  'alt+mod+esc',
  'ctrl+mod+q',
  'ctrl+mod+f',
  'shift+mod+3',
  'shift+mod+4',
  'shift+mod+5',
  'ctrl+up',
  'ctrl+down',
  'ctrl+left',
  'ctrl+right',
  ...'a c f h m n o p q s t v w x z ,'.split(' ').map((key) => `mod+${key}`),
])

function keyToken(event: KeyLike): string | null {
  if (MODIFIER_KEYS.has(event.key)) return null
  const code = event.code ?? ''

  // The physical key: with Option held, `key` is the accented character, not the letter.
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase()
  if (/^Digit\d$/.test(code)) return code.slice(5)
  if (code === 'Space') return 'space'

  return NAMED[event.key] ?? event.key.toLowerCase()
}

function canonical(modifiers: ReadonlySet<string>, key: string | null): string {
  const held = MODIFIERS.filter((modifier) => modifiers.has(modifier))

  return (key ? [...held, key] : held).join('+')
}

/** A combo split into its modifiers and its one other key, if it has one. */
export function parseCombo(combo: string): { modifiers: Set<string>; key: string | null } {
  const modifiers = new Set<string>()
  let key: string | null = null

  for (const raw of combo.split('+')) {
    const token = raw.trim().toLowerCase()

    if ((MODIFIERS as readonly string[]).includes(token)) modifiers.add(token)
    else if (token) key = token
  }

  return { modifiers, key }
}

/** The same combo with its modifiers in one fixed order, so two spellings compare equal. */
export function normalizeCombo(combo: string): string {
  const { modifiers, key } = parseCombo(combo)

  return canonical(modifiers, key)
}

/** What is held down at this event: the modifiers, and the key if it is not one of them. */
export function comboFromEvent(event: KeyLike): string {
  const modifiers = new Set<string>()

  if (event.ctrlKey) modifiers.add('ctrl')
  if (event.altKey) modifiers.add('alt')
  if (event.shiftKey) modifiers.add('shift')
  if (event.metaKey) modifiers.add('mod')

  return canonical(modifiers, keyToken(event))
}

/**
 * Why a combo is refused, or null when it may be saved. Control + Option comes first and has
 * no exception: those two together belong to VoiceOver, with or without other keys.
 */
export function shortcutProblem(
  combo: string,
  others: readonly { combo: string; name: string }[] = [],
): ShortcutVerdict {
  const { modifiers, key } = parseCombo(combo)
  const normal = canonical(modifiers, key)

  if (pcPanel && (modifiers.has('mod') || (modifiers.has('alt') && modifiers.has('ctrl'))))
    return { problem: 'reserved' }
  if (modifiers.has('ctrl') && modifiers.has('alt')) return { problem: 'voiceover' }
  if (key && RESERVED.has(key)) return { problem: 'reserved' }
  // A key needs a modifier that does not also type (Shift alone only makes capitals).
  if (
    key
      ? modifiers.size === 0 || (modifiers.size === 1 && modifiers.has('shift'))
      : modifiers.size < 2
  )
    return { problem: 'too_few' }
  if (pcPanel) {
    if (
      !key ||
      SYSTEM.has(normal) ||
      SYSTEM.has(normal.replace(/^ctrl\+/, 'mod+')) ||
      ['alt+tab', 'alt+f4', 'alt+space', 'ctrl+tab', 'ctrl+shift+tab'].includes(normal)
    )
      return { problem: 'reserved' }
  } else if (SYSTEM.has(normal)) return { problem: 'system' }
  const taken = others.find((other) => normalizeCombo(other.combo) === normal)

  return taken ? { problem: 'duplicate', name: taken.name } : null
}

export function shortcutProblemText(verdict: ShortcutVerdict, language?: SkyLanguage): string {
  switch (verdict?.problem) {
    case undefined:
      return ''
    case 'voiceover':
      return sky('Control + Option belongs to VoiceOver. Choose another combination.', {}, language)
    case 'too_few':
      return sky('Use at least two modifiers, or one modifier and a key.', {}, language)
    case 'reserved':
      return sky('That key is reserved.', {}, language)
    case 'system':
      return sky('macOS already uses that combination.', {}, language)
    case 'duplicate':
      return sky('Already in use by “{name}”.', { name: verdict.name ?? '' }, language)
  }
}

export function shortcutParts(combo: string, language?: SkyLanguage): string[] {
  const normal = normalizeCombo(combo)

  if (!normal) return []

  return comboParts(normal, !pcPanel).map((part) =>
    part === 'space' ? sky('Space', {}, language) : part,
  )
}

/** The combo as one string, for sentences and accessible names: `⌃⇧Espaço`. */
const WORDS = { ctrl: 'Control', alt: 'Option', shift: 'Shift', mod: 'Command' } as const

/** The keys as they are written on the keyboard, for who does not know the symbols. */
export function shortcutWords(combo: string, language?: SkyLanguage): string {
  if (pcPanel) return shortcutParts(combo, language).join(' + ')
  const { modifiers, key } = parseCombo(combo)
  const held = MODIFIERS.filter((name) => modifiers.has(name)).map((name) => WORDS[name])

  return (key ? [...held, ...shortcutParts(key, language)] : held).join(' + ')
}

export function shortcutText(combo: string, language?: SkyLanguage): string {
  return shortcutParts(combo, language).join(pcPanel ? '+' : '')
}
