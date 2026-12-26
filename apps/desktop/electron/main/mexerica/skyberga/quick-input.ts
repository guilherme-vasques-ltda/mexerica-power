// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Closed keyboard and window-scroll inputs that Quick sends to the admitted front window.

/** Mirrors `Shortcut.allowed` in skyberga-executor.swift. Quit, close, delete and confirm keys are absent. */
export const QUICK_SHORTCUTS = Object.freeze([
  'cmd+f',
  'cmd+l',
  'cmd+t',
  'cmd+r',
  'cmd+z',
  'cmd+[',
  'cmd+]',
  'cmd+=',
  'cmd+-',
  'cmd+0',
  'ctrl+tab',
  'ctrl+shift+tab',
  'up',
  'down',
  'left',
  'right',
  'pageup',
  'pagedown',
  'escape',
] as const)

/** The executors read the shortcuts of the Mac, and the one of Windows sends them as its own. */
export const executorKeys = (shortcut: string) =>
  shortcut === 'alt+left'
    ? 'cmd+['
    : shortcut === 'alt+right'
      ? 'cmd+]'
      : shortcut.endsWith('tab')
        ? shortcut
        : shortcut.replace(/^ctrl\+/, 'cmd+')

export type QuickShortcut = (typeof QUICK_SHORTCUTS)[number]

export type QuickInput =
  | { action: 'keys'; keys: QuickShortcut }
  | { action: 'window_scroll'; direction: 'up' | 'down'; amount: number }

export type QuickInputOutcome = 'sent' | 'refused' | 'unknown'

export function isQuickShortcut(value: unknown): value is QuickShortcut {
  return typeof value === 'string' && (QUICK_SHORTCUTS as readonly string[]).includes(value)
}

/** Quick never writes text: only closed shortcuts and whole-line window scrolls pass. */
export function isQuickInput(input: QuickInput): boolean {
  if (input.action === 'keys') return isQuickShortcut(input.keys)

  return (
    input.action === 'window_scroll' &&
    (input.direction === 'up' || input.direction === 'down') &&
    Number.isInteger(input.amount) &&
    input.amount >= 1 &&
    input.amount <= 10
  )
}

/** Maps a Quick scroll to window input: notches scroll lines, pages press Page Up/Down. */
export function quickScrollInput(args: {
  direction: string
  unit: 'notches' | 'page'
  amount: number
}): QuickInput | null {
  if (args.direction !== 'up' && args.direction !== 'down') return null
  if (args.unit === 'page')
    return args.amount === 1
      ? { action: 'keys', keys: args.direction === 'up' ? 'pageup' : 'pagedown' }
      : null
  const amount = Math.round(args.amount)

  return amount >= 1 && amount <= 10
    ? { action: 'window_scroll', direction: args.direction, amount }
    : null
}
