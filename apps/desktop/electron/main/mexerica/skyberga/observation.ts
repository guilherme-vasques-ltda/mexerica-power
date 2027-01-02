import type { Aim } from './aim.ts'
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
  pageClick?: import('./chrome-page-ask.ts').ChromePageClick
  pageStill?: () => boolean
  intent: ActionIntent
  draft?: DraftCheck
  /** The tab is looked at once more with the control in hand, right before it is pressed. */
  held?: boolean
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
  /** It may send, pay or delete where that is left to the person. */
  leaves?: boolean
  /** The button a click reaches, read on the window before any redaction. */
  aim?: Aim | null
}
export type DriverResult =
  | 'verified'
  | 'not_dispatched'
  | 'unknown'
  | 'mismatch'
  | {
      verification: 'verified' | 'unknown' | 'mismatch'
      evidence: ActionEvidence & Pick<ActionResult, 'via'>
      /** The press closed the sheet of its button, and the window under it is in front again. */
      closed?: true
    }
