import type { Raw } from './parse-raw.ts'
import type { BergaStep } from './step-types.ts'

const indexOf = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined

export function parseStepDependencies(
  step: Raw,
  live: boolean,
): Pick<BergaStep, 'index' | 'blockedBy'> {
  const index = indexOf(step.index)

  if (index === undefined) return {}
  if (!live || step.status !== 'pending' || !Array.isArray(step.blockedBy)) return { index }

  const blockedBy = [
    ...new Set(
      step.blockedBy.flatMap((value: unknown) => {
        const earlier = indexOf(value)

        return earlier !== undefined && earlier < index ? [earlier] : []
      }),
    ),
  ]

  return { index, ...(blockedBy.length ? { blockedBy } : {}) }
}
