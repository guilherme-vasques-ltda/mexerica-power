import { BOT_CAPABILITIES_PATH } from './approval-default.ts'

const STATUSES = ['running', 'stopped', 'choosing', 'finished'] as const
const FAILURES = ['unsupported', 'offline', 'sign_in', 'timeout', 'no_answer', 'limit'] as const
const SIDES = ['a', 'b'] as const
const CHOICES = ['a', 'b', 'tie'] as const

export const MIN_COMPARE_CASES = 3
export const MAX_COMPARE_CASES = 5

export type ComparisonStatus = (typeof STATUSES)[number]
export type ComparisonFailure = (typeof FAILURES)[number]
export type ComparisonSide = (typeof SIDES)[number]
export type ComparisonChoice = (typeof CHOICES)[number]
export type ComparisonCaseOffer = { id: string; title: string; prompt: string; watch: string }
export type ComparisonAnswers = { a: string; b: string }
export type ComparisonCase = ComparisonCaseOffer & {
  answers?: ComparisonAnswers
  same?: true
  choice?: ComparisonChoice
  /** Only when the comparison is finished: until then nothing names the new side. */
  newSide?: ComparisonSide
}
export type ComparisonTotals = { new: number; old: number; tie: number; same: number }
export type Comparison = {
  id: string
  status: ComparisonStatus
  failure?: ComparisonFailure
  beforeRevision: number
  afterRevision: number
  progress: { done: number; total: number }
  cases: ComparisonCase[]
  totals?: ComparisonTotals
  createdAt: string
}
export type ComparisonOffer = {
  supported: boolean
  beforeRevision?: number
  afterRevision?: number
  cases: ComparisonCaseOffer[]
  comparison?: Comparison
}
export type ComparisonBotRef = { teamId: string; sessionId: string }
export type ComparisonRef = ComparisonBotRef & { id: string }
export type StartComparisonRequest = ComparisonBotRef & {
  id: string
  caseIds: string[]
  beforeRevision: number
  afterRevision: number
}
export type ChooseComparisonRequest = ComparisonRef & {
  caseId: string
  choice: ComparisonChoice
}

export type InstructionCompareWindowApi = {
  mexericaInstructionCompareOffered(): Promise<boolean>
  /** Null on a 404: the server is older or has the feature switched off. */
  mexericaInstructionComparisons(bot: ComparisonBotRef): Promise<ComparisonOffer | null>
  /** `id` names the request: sending it again never runs the comparison twice. */
  mexericaStartInstructionComparison(request: StartComparisonRequest): Promise<Comparison>
  mexericaInstructionComparison(request: ComparisonRef): Promise<Comparison>
  mexericaStopInstructionComparison(request: ComparisonRef): Promise<Comparison>
  mexericaResumeInstructionComparison(request: ComparisonRef): Promise<Comparison>
  mexericaChooseInstructionComparison(request: ChooseComparisonRequest): Promise<Comparison>
}

export const instructionComparePath = ({ sessionId }: ComparisonBotRef, rest = '') =>
  `/agent/conversations/${encodeURIComponent(sessionId)}/comparisons${rest}`

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const isRevision = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

/** The offer card only shows when both versions and at least three approved cases exist. */
export const comparableOffer = (offer: ComparisonOffer): boolean =>
  offer.supported &&
  offer.beforeRevision !== undefined &&
  offer.afterRevision !== undefined &&
  offer.cases.length >= MIN_COMPARE_CASES

/** Only `instructionCompare: 1` counts: with an older server nothing is offered. */
export async function readInstructionCompareOffer(read: (path: string) => Promise<unknown>) {
  const features = await read(BOT_CAPABILITIES_PATH).catch(() => null)

  return isObject(features) && features.instructionCompare === 1
}

function parseOfferCase(value: unknown): ComparisonCaseOffer | null {
  if (!isObject(value)) return null

  const { id, title, prompt, watch } = value

  if (typeof id !== 'string' || typeof title !== 'string' || typeof prompt !== 'string') return null

  return { id, title, prompt, watch: typeof watch === 'string' ? watch : '' }
}

function parseAnswers(value: unknown): ComparisonAnswers | undefined {
  if (!isObject(value) || typeof value.a !== 'string' || typeof value.b !== 'string')
    return undefined

  return { a: value.a, b: value.b }
}

function parseCase(value: unknown, finished: boolean): ComparisonCase | null {
  const base = parseOfferCase(value)

  if (!base || !isObject(value)) return null

  const answers = parseAnswers(value.answers)
  const choice = CHOICES.find((known) => known === value.choice)
  const newSide = SIDES.find((known) => known === value.newSide)

  return {
    ...base,
    ...(answers ? { answers } : {}),
    ...(value.same === true ? { same: true as const } : {}),
    ...(choice ? { choice } : {}),
    ...(finished && newSide ? { newSide } : {}),
  }
}

function parseTotals(value: unknown): ComparisonTotals | undefined {
  if (!isObject(value)) return undefined

  const { new: fresh, old, tie, same } = value

  if (![fresh, old, tie, same].every(isCount)) return undefined

  return { new: fresh as number, old: old as number, tie: tie as number, same: same as number }
}

/** Throws only when the answer is not a comparison at all; unknown fields are ignored. */
export function parseComparison(value: unknown): Comparison {
  if (!isObject(value) || typeof value.id !== 'string') throw new Error('Unreadable comparison')

  const status = STATUSES.find((known) => known === value.status)

  if (!status) throw new Error('Unreadable comparison')
  if (!isRevision(value.beforeRevision) || !isRevision(value.afterRevision))
    throw new Error('Unreadable comparison')

  const { progress } = value

  if (
    !isObject(progress) ||
    !isCount(progress.done) ||
    !isCount(progress.total) ||
    !Array.isArray(value.cases)
  )
    throw new Error('Unreadable comparison')

  const finished = status === 'finished'
  const failure = FAILURES.find((known) => known === value.failure)
  const totals = finished ? parseTotals(value.totals) : undefined

  return {
    id: value.id,
    status,
    ...(failure ? { failure } : {}),
    beforeRevision: value.beforeRevision,
    afterRevision: value.afterRevision,
    progress: { done: progress.done, total: progress.total },
    cases: value.cases.flatMap((each) => parseCase(each, finished) ?? []),
    ...(totals ? { totals } : {}),
    createdAt: typeof value.createdAt === 'string' ? value.createdAt : '',
  }
}

export function parseComparisonItem(value: unknown): Comparison {
  if (!isObject(value)) throw new Error('Unreadable comparison')

  return parseComparison(value.item)
}

export function parseComparisonOffer(value: unknown): ComparisonOffer {
  if (!isObject(value) || !Array.isArray(value.cases))
    throw new Error('Unreadable comparison offer')

  const comparison = (() => {
    if (!isObject(value.comparison)) return undefined

    try {
      return parseComparison(value.comparison)
    } catch {
      return undefined
    }
  })()

  return {
    supported: value.supported === true,
    ...(isRevision(value.beforeRevision) ? { beforeRevision: value.beforeRevision } : {}),
    ...(isRevision(value.afterRevision) ? { afterRevision: value.afterRevision } : {}),
    cases: value.cases.flatMap((each) => parseOfferCase(each) ?? []),
    ...(comparison ? { comparison } : {}),
  }
}
