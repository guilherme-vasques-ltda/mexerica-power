import { isMac } from '../../lib/platform.ts'

import { effortRows } from './effortRows.ts'

import type { SessionConfigOption } from '../../api/session-config-types'

const OVERLAY = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'

/** Ctrl+Shift+, / . on macOS; Alt+Shift+, / . elsewhere, keeping Team settings free. */
export function effortStepCombos(mac: boolean): [string, string] {
  return mac ? ['ctrl+shift+,', 'ctrl+shift+.'] : ['alt+shift+,', 'alt+shift+.']
}

export const EFFORT_STEP_COMBOS = effortStepCombos(isMac)

type StepEvent = Pick<
  KeyboardEvent,
  'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey' | 'code' | 'isComposing' | 'defaultPrevented'
> & { target: EventTarget | null }

/** Whether only the platform's step modifiers (plus Shift) are held down. */
function hasStepModifiers(event: StepEvent, mac: boolean): boolean {
  if (!event.shiftKey) return false
  if (mac) return event.ctrlKey && !event.metaKey && !event.altKey

  return event.altKey && !event.ctrlKey && !event.metaKey
}

/** -1 lowers the effort, 1 raises it; null when the key event is neither shortcut. */
export function effortStepDirection(event: StepEvent, mac: boolean): -1 | 1 | null {
  if (event.defaultPrevented || event.isComposing) return null
  const target = event.target as { closest?: (selector: string) => unknown } | null

  if (target?.closest?.(OVERLAY) || !hasStepModifiers(event, mac)) return null
  if (event.code === 'Comma') return -1
  if (event.code === 'Period') return 1

  return null
}

/** The level one step away from `from` (a pending pick) or the current one; undefined at an edge. */
export function steppedEffort(
  effort: SessionConfigOption | undefined,
  from: string | undefined,
  step: -1 | 1,
): string | undefined {
  const rows = effortRows(effort)

  if (rows.length === 0) return undefined
  const start = rows.some((row) => row.value === from)
    ? from
    : rows.find((row) => row.current)?.value
  const index = rows.findIndex((row) => row.value === start)

  if (index < 0) return rows[step < 0 ? 0 : rows.length - 1].value

  return rows[index + step]?.value
}
