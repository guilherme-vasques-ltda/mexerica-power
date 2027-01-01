import type { BergaStep } from './step-types.ts'

/** How many steps wait on this one, directly or through another. */
export function stepsAfter(steps: readonly BergaStep[], step: BergaStep): number {
  const held = new Set([step.index])

  // A step only waits on earlier ones.
  for (const { index, blockedBy } of steps)
    if (blockedBy?.some((earlier) => held.has(earlier))) held.add(index)

  return held.size - 1
}
