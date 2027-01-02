export type OutcomeDay = 14 | 28
export const OUTCOME_DAYS: OutcomeDay[] = [14, 28]

export type PageVersion = {
  id: string
  title: string
  version: number
  updated: number
  expiresAt?: number
}
export type Counts = { before: number | null; after: number | null }
export type MeasuredPage = Counts & { id: string }
export type OutcomeMeasurements = {
  day: OutcomeDay
  fullWindows: boolean
  target: Counts
  controls: MeasuredPage[]
}
export type ReviewInput = OutcomeMeasurements & { decision: string; previewId: string }
export type OutcomeResult = {
  state: 'improved' | 'no_improvement' | 'insufficient' | 'page_changed'
  used: string[]
  excluded: string[]
  targetChange?: number
  controlChange?: number
}
export type OutcomePreview = OutcomeResult & { previewId: string }
export type OutcomeReview = Omit<ReviewInput, 'day' | 'previewId'> & {
  result: OutcomeResult
  recordedAt: string
}
export type PageOutcome = {
  id: string
  target: PageVersion
  goal: string
  measure: string
  direction: 'higher' | 'lower'
  controls: PageVersion[]
  reviews?: Partial<Record<OutcomeDay, OutcomeReview>>
}
export type StartOutcome = {
  pageId: string
  version: number
  updated: number
  goal: string
  measure: string
  direction: 'higher' | 'lower'
  controls: string[]
}

export function outcomePeriod(published: number, day: OutcomeDay) {
  const ms = published * 1000
  const span = day * 86_400_000

  return { start: ms - span, published: ms, end: ms + span }
}
