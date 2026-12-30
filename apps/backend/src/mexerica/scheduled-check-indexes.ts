import { setupGoalIndexes } from './goals/store'
import { setupLoopIndexes } from './loops/store'
import { setupScheduledCheckIndexes } from './scheduled-gate/once/store'

// Keep independent groups so an index conflict cannot skip a different kind of check.
export const scheduledCheckGroups: [string, () => Promise<unknown>][] = [
  ['mexerica-loops', setupLoopIndexes],
  ['mexerica-goals', setupGoalIndexes],
  ['mexerica-scheduled-checks', setupScheduledCheckIndexes],
]
