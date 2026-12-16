import { bool, literal, record, refine, type Infer } from './schema.ts'

export const ACTION_VIAS = Object.freeze([
  'ax-press',
  'ax-focus',
  'ax-insert',
  'ax-value',
  'ax-confirm',
  'pid-events',
  'hid-events',
  'paste-protected',
] as const)
export const isActionVia = literal(...ACTION_VIAS)
export type ActionVia = Infer<typeof isActionVia>

// Only these localizable codes can leave main. Never truncate raw AX text into a summary.
export const OBSERVED_SUMMARIES = Object.freeze([
  'focus_changed',
  'value_changed',
  'selection_changed',
  'state_changed',
  'window_changed',
  'content_changed',
  'no_change',
  'unconfirmed',
] as const)
export const isObservedSummary = literal(...OBSERVED_SUMMARIES)
export type ObservedSummary = Infer<typeof isObservedSummary>
export const evidenceFields = Object.freeze({
  verified: bool,
  via: isActionVia,
  observedSummary: isObservedSummary,
})
export function consistentEvidence(evidence: {
  verified?: boolean
  observedSummary?: ObservedSummary
}): boolean {
  return (
    evidence.verified !== true ||
    (evidence.observedSummary !== 'no_change' && evidence.observedSummary !== 'unconfirmed')
  )
}
export const isActionEvidence = refine(record({}, evidenceFields), consistentEvidence)
export type ActionEvidence = Infer<typeof isActionEvidence>
