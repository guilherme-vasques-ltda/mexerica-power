import { isRecoverChoice, isWorkflowFailureCause } from './contract.ts'

import type {
  HandoffExcerpt,
  HandoffPreview,
  WorkflowFailure,
  WorkflowSetAside,
  WorkflowStepBot,
} from './contract.ts'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Why a run waits for a choice; undefined when it does not, or when the server is older. */
export function parseFailure(value: unknown): WorkflowFailure | undefined {
  if (!isRecord(value) || typeof value.stageKey !== 'string') return undefined
  if (!Number.isSafeInteger(value.version)) return undefined
  const choices: unknown[] = Array.isArray(value.choices) ? value.choices : []

  return {
    stageKey: value.stageKey,
    cause: isWorkflowFailureCause(value.cause) ? value.cause : 'unknown',
    said: typeof value.said === 'string' && value.said.trim() ? value.said : null,
    version: value.version as number,
    choices: choices.filter(
      (choice): choice is WorkflowFailure['choices'][number] =>
        choice === 'cancel' || isRecoverChoice(choice),
    ),
    canGuide: value.canGuide === true,
    ...(value.canPreviewHandoff === true ? { canPreviewHandoff: true } : {}),
    ...(value.repeatRequired === true ? { repeatRequired: true } : {}),
  }
}

function parseHandoffExcerpt(value: unknown): HandoffExcerpt | null {
  if (!isRecord(value)) return null
  const { state, text } = value

  if (state === 'absent' || state === 'omitted') return { state }
  if ((state === 'complete' || state === 'partial') && typeof text === 'string' && text)
    return { state, text }

  return null
}

export function parseHandoffPreview(value: unknown): HandoffPreview | null {
  if (!isRecord(value)) return null
  const { guidance } = value
  const input = parseHandoffExcerpt(value.input)
  const previousOutput = parseHandoffExcerpt(value.previousOutput)

  if (!input || !previousOutput || !(guidance === null || typeof guidance === 'string')) return null

  return { input, previousOutput, guidance }
}

export function parseSetAside(value: unknown): WorkflowSetAside[] {
  if (!Array.isArray(value)) return []

  return value.flatMap((row: unknown): WorkflowSetAside[] =>
    isRecord(row) &&
    typeof row.stageKey === 'string' &&
    (row.choice === 'skip' || row.choice === 'confirm')
      ? [{ stageKey: row.stageKey, choice: row.choice }]
      : [],
  )
}

export function parseStepBots(value: unknown): WorkflowStepBot[] {
  if (!Array.isArray(value)) return []

  return value.flatMap((row: unknown): WorkflowStepBot[] =>
    isRecord(row) && typeof row.stageKey === 'string'
      ? [
          {
            stageKey: row.stageKey,
            sessionId: typeof row.sessionId === 'string' && row.sessionId ? row.sessionId : null,
          },
        ]
      : [],
  )
}
