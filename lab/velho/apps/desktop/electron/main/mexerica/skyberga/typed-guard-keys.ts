// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a Live key does to the line being typed, so keys and typed text share one line guard.

export type KeyEffect = {
  types?: string
  /** It drops the whole line. */
  clears?: boolean
  /** It may add text that was never seen here, or move where the next text lands. */
  unread?: boolean
}

const NAMED: Readonly<Record<string, string>> = {
  space: ' ',
  delete: '\b',
  backspace: '\b',
}
/** Return and Enter, and the control keys a shell reads as Return. */
const CONTROL_RETURN = new Set(['j', 'm', 'o'])
/** Command combos that put text in the field, or bring some back. */
const EDITING = new Set(['v', 'x', 'y', 'z', 'delete', 'backspace', 'left', 'right', 'up', 'down'])

export function keyEffect(keys: string): KeyEffect {
  const parts = keys.split('+')
  const key = parts.pop() ?? ''
  const plain = parts.length === 0
  const shifted = parts.length === 1 && parts[0] === 'shift'

  if (key === 'return' || key === 'enter') return { types: '\n' }
  if (parts.length === 1 && parts[0] === 'ctrl') {
    if (key === 'c') return { clears: true }
    if (CONTROL_RETURN.has(key)) return { types: '\n' }
  }
  // Down walks a menu or a list. In a shell it brings text back only after another history key.
  if (plain && key === 'down') return {}
  if (plain || shifted) {
    if (NAMED[key]) return { types: NAMED[key] }
    if (/^[a-z]$/u.test(key)) return { types: shifted ? key.toUpperCase() : key }
    if (plain && key.length === 1) return { types: key }
  }
  if (parts.includes('cmd') && !EDITING.has(key)) return {}

  return { unread: true }
}
