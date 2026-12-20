import { EFFORT_STEP_COMBOS } from './effortStep.ts'

import type { ShortcutGroup } from '../../lib/shortcutsCatalog'

/** Hides the effort rows from the shortcuts sheet while their shortcuts are turned off. */
export function visibleShortcutGroups(groups: ShortcutGroup[], effortOn: boolean): ShortcutGroup[] {
  if (effortOn) return groups
  const effortCombos = EFFORT_STEP_COMBOS as readonly string[]

  return groups.map((group) => ({
    ...group,
    entries: group.entries.filter(
      (entry) =>
        !(entry.combos.length > 0 && entry.combos.every((combo) => effortCombos.includes(combo))),
    ),
  }))
}
