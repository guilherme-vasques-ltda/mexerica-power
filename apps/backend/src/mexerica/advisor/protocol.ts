const PHASES = ['plan', 'execute', 'verify'] as const
const ERRORS = ['check-failed', 'missing-input'] as const
const RISKS = ['unverified-effect', 'irreversible-effect'] as const
const STEPS = ['check-preconditions', 'try-alternative', 'review-result', 'ask-human'] as const
const PRECAUTIONS = ['unverified-input', 'unverified-effect', 'repeat-failure'] as const
const STOPS = ['validation-failed', 'needs-human'] as const

type Phase = (typeof PHASES)[number]
type Failure = (typeof ERRORS)[number]
type ClassifiedRisk = (typeof RISKS)[number]

type Checkpoint = { pause: 'safe' | 'unsupported' }

export type Observation = { sequence: number; step: number; phase: Phase } & (
  | ({ kind: 'failure'; error: Failure } & Checkpoint)
  | ({ kind: 'before-action'; risk: ClassifiedRisk } & Checkpoint)
  | { kind: 'progress' | 'approval-wait' | 'denied' | 'cancelled' }
)

export type Seen = {
  sequence: number
  step: number
  phase: Phase
  error?: Failure
}

export type Context =
  | { phase: Phase; reason: 'repeated-error'; error: Failure }
  | { phase: Phase; reason: 'classified-risk'; risk: ClassifiedRisk }

export type Advice = Readonly<{
  steps: readonly (typeof STEPS)[number][]
  risk: (typeof PRECAUTIONS)[number]
  stop: (typeof STOPS)[number]
}>

export function oneOf<T>(values: readonly T[], value: unknown): value is T {
  return values.some((allowed) => allowed === value)
}

export function isFresh(event: Observation, previous?: Seen): boolean {
  return Number.isSafeInteger(event.sequence) && event.sequence > (previous?.sequence ?? 0)
}

export function snapshot(event: Observation): Seen | undefined {
  if (!oneOf(PHASES, event.phase) || !Number.isSafeInteger(event.step) || event.step < 1)
    return undefined
  const error = event.kind === 'failure' && oneOf(ERRORS, event.error) ? event.error : undefined

  return {
    sequence: event.sequence,
    step: event.step,
    phase: event.phase,
    ...(error ? { error } : {}),
  }
}

export function follows(previous: Seen | undefined, seen: Seen): boolean {
  return (
    previous !== undefined &&
    previous.sequence + 1 === seen.sequence &&
    previous.step === seen.step &&
    previous.phase === seen.phase
  )
}

export function isPaused(event: Observation): boolean {
  return 'pause' in event && event.pause === 'safe'
}

export function sameCheckpoint(pending: Context, current: Context | undefined): boolean {
  if (current?.phase !== pending.phase) return false

  return pending.reason === 'repeated-error'
    ? current.reason === 'repeated-error' && current.error === pending.error
    : current.reason === 'classified-risk' && current.risk === pending.risk
}

export function triggerContext(event: Observation, repeated: boolean): Context | undefined {
  if (event.kind === 'before-action' && oneOf(RISKS, event.risk)) {
    return { reason: 'classified-risk', phase: event.phase, risk: event.risk }
  }
  if (event.kind === 'failure' && repeated && oneOf(ERRORS, event.error)) {
    return { reason: 'repeated-error', phase: event.phase, error: event.error }
  }

  return undefined
}

export function decodeAdvice(value: unknown): Advice | undefined {
  if (!value || typeof value !== 'object') return undefined
  const { steps, risk, stop } = value as Record<string, unknown>

  if (
    Object.keys(value).length !== 3 ||
    !Object.hasOwn(value, 'steps') ||
    !Object.hasOwn(value, 'risk') ||
    !Object.hasOwn(value, 'stop') ||
    !Array.isArray(steps) ||
    steps.length < 1 ||
    steps.length > 3 ||
    !oneOf(PRECAUTIONS, risk) ||
    !oneOf(STOPS, stop)
  )
    return undefined

  const checked: (typeof STEPS)[number][] = []

  for (const step of steps as unknown[]) {
    if (!oneOf(STEPS, step) || checked.includes(step)) return undefined
    checked.push(step)
  }

  return { steps: checked, risk, stop }
}
