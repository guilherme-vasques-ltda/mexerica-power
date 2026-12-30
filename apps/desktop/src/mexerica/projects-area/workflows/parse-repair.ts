// Repairs (MEP-1627) as the server sends them, keeping only what this app knows.
import { isRunDecision, isWorkflowId, isWorkflowRepairPhase } from './contract.ts'

import type {
  StoppedAutomation,
  WorkflowRepair,
  WorkflowRepairPreview,
  WorkflowRepairStep,
} from './contract.ts'

const RECORD = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
const text = (value: unknown): value is string => typeof value === 'string'
const nonNegative = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0
const count = (value: unknown): number => (nonNegative(value) ? value : 0)
const dateText = (value: unknown): string | null => (text(value) ? value : null)

function parseRepairPreview(value: unknown): WorkflowRepairPreview | null {
  const preview = RECORD(value)

  if (!preview || !nonNegative(preview.version) || !text(preview.name)) return null

  return {
    version: preview.version,
    name: preview.name,
    failures: count(preview.failures),
    stoppedAt: dateText(preview.stoppedAt),
    lastGoodRunAt: dateText(preview.lastGoodRunAt),
  }
}

function parseRepairStep(value: unknown): WorkflowRepairStep[] {
  const step = RECORD(value)

  if (!step || !text(step.stageKey) || !isWorkflowRepairPhase(step.phase)) return []

  return [
    {
      stageKey: step.stageKey,
      phase: step.phase,
      preview: parseRepairPreview(step.preview),
      approvedAt: dateText(step.approvedAt),
      proofAt: dateText(step.proofAt),
      undoneAt: dateText(step.undoneAt),
    },
  ]
}

/** What a run says about its repair; undefined for other runs and for older servers. */
export function parseRepair(value: unknown): WorkflowRepair | undefined {
  const repair = RECORD(value)

  if (!repair || !Array.isArray(repair.steps)) return undefined

  return {
    mine: repair.mine === true,
    steps: repair.steps.flatMap(parseRepairStep),
    choices: Array.isArray(repair.choices)
      ? repair.choices.filter((choice: unknown) => isRunDecision(choice) && choice !== 'return')
      : [],
  }
}

/** The person's stopped automations, keeping only well-formed entries. */
export function parseStoppedAutomations(value: unknown): StoppedAutomation[] {
  const list = RECORD(value)?.automations

  if (!Array.isArray(list)) return []

  return list.flatMap((entry: unknown) => {
    const row = RECORD(entry)

    if (!row || !isWorkflowId(row.id) || !text(row.name)) return []

    return [
      {
        id: row.id,
        name: row.name,
        failures: count(row.failures),
        stoppedAt: dateText(row.stoppedAt),
      },
    ]
  })
}
