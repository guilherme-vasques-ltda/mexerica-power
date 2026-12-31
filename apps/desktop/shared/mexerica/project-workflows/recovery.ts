// Project workflows (MEP-1791): an agent step that failed, and how a person goes on after it.
export const WORKFLOW_FAILURE_CAUSES = [
  'attempts_exhausted',
  'no_answer',
  'interrupted',
  'reported',
  'bot_missing',
] as const
export type WorkflowFailureCause = (typeof WORKFLOW_FAILURE_CAUSES)[number]

export const RECOVER_CHOICES = ['retry', 'handoff', 'skip', 'confirm'] as const
export type RecoverChoice = (typeof RECOVER_CHOICES)[number]

export const GUIDANCE_LIMIT = 500

/** Present only while a run waits for that choice, on a server that takes it. */
export type WorkflowFailure = {
  stageKey: string
  /** `unknown` is a cause only a newer server knows. */
  cause: WorkflowFailureCause | 'unknown'
  /** What the Bot reported, when it did and this person may read it. */
  said: string | null
  /** The run as this person sees it: a choice is good for this version only. */
  version: number
  /** What this person may answer; empty for who only looks. `cancel` is the usual cancel. */
  choices: (RecoverChoice | 'cancel')[]
  /** Whether this person may also write to the Bot, so a new try can carry their guidance. */
  canGuide: boolean
  /** Older servers support the handoff without a preview. */
  canPreviewHandoff?: true
  repeatRequired?: true
}

/** A failed step a person skipped, or marked as done after checking it. */
export type WorkflowSetAside = {
  stageKey: string
  choice: Exclude<RecoverChoice, 'retry' | 'handoff'>
}

/** A step handed to another Bot; its conversation is told only to the person who owns it. */
export type WorkflowStepBot = { stageKey: string; sessionId: string | null }

export type RecoverAnswer = {
  choice: RecoverChoice
  version: number
  guidance?: string
  /** The person's own Bot conversation that takes the step over; only with `handoff`. */
  sessionId?: string
  checked?: true
}

export type HandoffPreviewRequest = Pick<RecoverAnswer, 'version' | 'guidance'> & {
  sessionId: string
}

export type HandoffExcerpt =
  { state: 'complete' | 'partial'; text: string } | { state: 'absent' | 'omitted' }

export type HandoffPreview = {
  input: HandoffExcerpt
  previousOutput: HandoffExcerpt
  guidance: string | null
}

const CAUSE = new Set<unknown>(WORKFLOW_FAILURE_CAUSES)
const CHOICE = new Set<unknown>(RECOVER_CHOICES)

export const isWorkflowFailureCause = (value: unknown): value is WorkflowFailureCause =>
  CAUSE.has(value)
export const isRecoverChoice = (value: unknown): value is RecoverChoice => CHOICE.has(value)
