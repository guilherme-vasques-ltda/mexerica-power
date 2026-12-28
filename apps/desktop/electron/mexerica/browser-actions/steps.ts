/** The same narrow vocabulary is checked at both ends of the device tunnel. */
export type BrowserStep =
  | { kind: 'click'; ref: string }
  | { kind: 'fill' | 'select'; ref: string; text: string }
  | { kind: 'scroll'; deltaY: number }

const publicText = (value: unknown) =>
  typeof value === 'string' && value.length > 0 && value.length <= 500

function validStep(raw: unknown): raw is BrowserStep {
  if (!raw || typeof raw !== 'object') return false
  const step = raw as Record<string, unknown>
  const count = Object.keys(step).length

  if (step.kind === 'scroll') {
    return (
      count === 2 &&
      typeof step.deltaY === 'number' &&
      Number.isInteger(step.deltaY) &&
      step.deltaY !== 0 &&
      Math.abs(step.deltaY) <= 2000
    )
  }
  if (typeof step.ref !== 'string' || !/^e[1-9]\d{0,7}$/.test(step.ref)) return false
  if (step.kind === 'click') return count === 2

  return (step.kind === 'fill' || step.kind === 'select') && count === 3 && publicText(step.text)
}

export function validSteps(steps?: BrowserStep[]): steps is BrowserStep[] {
  return (
    Array.isArray(steps) &&
    steps.length > 0 &&
    steps.length <= 5 &&
    steps.every(
      (step, index) => validStep(step) && (step.kind !== 'click' || index === steps.length - 1),
    )
  )
}
