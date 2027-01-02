import { cachedSwitch } from '../cached-switch.ts'

export const EFFORT_SHORTCUTS_KEY = 'mexerica.effortShortcuts'

/** Whether the effort shortcuts work on this computer; on unless turned off. */
const effortShortcuts = cachedSwitch(EFFORT_SHORTCUTS_KEY)

export const readEffortShortcutsEnabled = effortShortcuts.read
export const setEffortShortcutsEnabled = effortShortcuts.set
export const useEffortShortcutsEnabled = effortShortcuts.use
export const resetEffortShortcutsForTest = effortShortcuts.reset
