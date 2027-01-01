import type { Ending } from './label-ending.ts'
import type {
  ActionEvidence,
  ActionIntent,
  ActionResult,
  ApprovalChallenge,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { DraftCheck } from './step-draft.ts'
import type { TabWatch } from './step-tab.ts'

/** The control a step found on the screen. */
export type Observation = {
  intent: ActionIntent
  draft?: DraftCheck
  /** Unredacted, local-only identity from the trusted locator. */
  identity: string
  geometryExpiresAt: number
  /** Native capability, private to main and obtained again after approval. */
  elementToken?: string
  redactedSummary?: string
  /** What the whole window showed in the reading this control came from. */
  place?: () => string
  /** The helper's numbers for the tab in front during that reading. Never sent. */
  tab?: () => string | undefined
  /**
   * Whether the window kept its title since that reading, and `moved` saw no other tab in this
   * look. Asked right before the write.
   */
  still?: (signal: AbortSignal, moved?: TabWatch['moved']) => boolean | Promise<boolean>
  lock?: ApprovalChallenge['lock'] | null
  /** What the click sends or deletes, read on the window before any redaction. */
  ending?: Ending | null
}
export type DriverResult =
  | 'verified'
  | 'not_dispatched'
  | 'unknown'
  | 'mismatch'
  | {
      verification: 'verified' | 'unknown' | 'mismatch'
      evidence: ActionEvidence & Pick<ActionResult, 'via'>
    }
