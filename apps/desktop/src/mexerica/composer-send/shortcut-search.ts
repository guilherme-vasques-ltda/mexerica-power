import { comboParts, comboText, isMac } from '../../lib/platform.ts'

import type { ShortcutGroup } from '../../lib/shortcutsCatalog.ts'

type KeyNames = Readonly<Record<string, readonly string[]>>

const COMMON_KEY_NAMES: KeyNames = {
  ctrl: ['control', 'ctl'],
  esc: ['escape'],
  pageup: ['pgup', 'page up'],
  pagedown: ['pgdn', 'pgdown', 'page down'],
  up: ['arrowup', 'up arrow'],
  down: ['arrowdown', 'down arrow'],
  left: ['arrowleft', 'left arrow'],
  right: ['arrowright', 'right arrow'],
  plus: ['+'],
  minus: ['-'],
  '/': ['slash'],
}

const MAC_KEY_NAMES: KeyNames = {
  mod: ['command', 'cmd'],
  alt: ['option', 'opt'],
  enter: ['return'],
}

function fold(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()
}

function aliases(combo: string, mac: boolean, localNames: KeyNames): string[][] {
  const shown = comboParts(combo, mac)

  return combo.split('+').map((part, index) => {
    const token = part.toLowerCase() === 'mod' && !mac ? 'ctrl' : part.toLowerCase()

    return [
      ...(token === 'mod' ? [] : [token]),
      shown[index],
      ...(COMMON_KEY_NAMES[token] ?? []),
      ...(mac ? (MAC_KEY_NAMES[token] ?? []) : []),
      ...(localNames[token] ?? []),
    ].map(fold)
  })
}

function exactCombination(parts: string[][], keys: string[]): boolean {
  if (parts.length !== keys.length) return false

  const unused = [...parts]

  return keys.every((key) => {
    const index = unused.findIndex((names) => names.includes(key))

    if (index < 0) return false
    unused.splice(index, 1)

    return true
  })
}

function matchesCombo(combo: string, query: string, mac: boolean, keyNames: KeyNames): boolean {
  const shown = fold(comboText(combo, mac))

  if (query === shown) return true
  const parts = aliases(combo, mac, keyNames)
  const compactMac = mac && /^[⌘⌥⌃⇧]+/u.exec(query)?.[0]

  if (compactMac && !query.includes('+')) {
    const key = query.slice(compactMac.length).trim()

    if (key) return exactCombination(parts, [...(compactMac.match(/[⌘⌥⌃⇧]/gu) ?? []), key])
  }
  const terms = query.split(/\s+/)

  if (query.includes('+') && query !== '+') {
    const keys = query
      .replace(/\+\s*\+$/, '+plus')
      .split('+')
      .map(fold)

    if (keys.at(-1) === '')
      return keys.slice(0, -1).every((key) => parts.some((p) => p.includes(key)))

    return exactCombination(parts, keys)
  }

  return terms.every((term) => parts.some((names) => names.some((name) => name.includes(term))))
}

export function filterShortcutGroups(
  groups: ShortcutGroup[],
  query: string,
  mac: boolean = isMac,
  keyNames: KeyNames = {},
): ShortcutGroup[] {
  const needle = fold(query)

  if (!needle) return groups

  return groups.flatMap((group) => {
    const entries = group.entries.filter(
      (entry) =>
        [entry.label, ...(entry.searchTerms ?? [])].some((name) => fold(name).includes(needle)) ||
        entry.combos.some((combo) => matchesCombo(combo, needle, mac, keyNames)),
    )

    return entries.length > 0 ? [{ ...group, entries }] : []
  })
}
