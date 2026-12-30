import { isRecoverChoice, isWorkflowFailureCause } from './contract.ts'

import type { WorkflowFailure, WorkflowSetAside, WorkflowStepBot } from './contract.ts'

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
    ...(isRecord(value.repeat) &&
    typeof value.repeat.retry === 'string' &&
    typeof value.repeat.handoff === 'string'
      ? { repeat: { retry: value.repeat.retry, handoff: value.repeat.handoff } }
      : {}),
    choices: choices.filter(
      (choice): choice is WorkflowFailure['choices'][number] =>
        choice === 'cancel' || isRecoverChoice(choice),
    ),
    canGuide: value.canGuide === true,
  }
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
