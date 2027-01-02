import { t } from '../../../i18n/index.ts'

import type { WorkflowStage } from './model'

export type DraftStep = Extract<WorkflowStage, { kind: 'agent_step' | 'human_approval' }>

export const canEditStages = (stages: WorkflowStage[]): stages is DraftStep[] =>
  stages.every(
    (step) => step.kind === 'agent_step' || (step.kind === 'human_approval' && !step.onReject),
  )

export const stepText = (step: DraftStep) =>
  step.kind === 'agent_step' ? step.instructions : step.prompt

export const validDraft = (name: string, steps: DraftStep[]) =>
  Boolean(name.trim()) &&
  steps.length > 0 &&
  steps.every((step) => step.title.trim() && stepText(step).trim())

/** The draft has one order. Only a human approval after a marked step covers it there. */
export function checkApprovalCoverage(steps: DraftStep[], changes: ReadonlySet<string>) {
  const lastChange = steps.findLastIndex(
    (step) => step.kind === 'agent_step' && changes.has(step.key),
  )

  if (lastChange === -1) return { state: 'unmarked' } as const
  const lastApproval = steps.findLastIndex((step) => step.kind === 'human_approval')

  if (lastApproval > lastChange) return { state: 'covered' } as const
  const start = Math.max(0, lastApproval)

  return { state: 'uncovered', path: steps.slice(start), start } as const
}

const newKey = () => crypto.randomUUID().replaceAll('-', '')

export const newAgentStep = (): DraftStep => ({
  kind: 'agent_step',
  key: newKey(),
  title: '',
  instructions: '',
  timeoutMinutes: 30,
})

export const newApprovalStep = (): DraftStep => ({
  kind: 'human_approval',
  key: newKey(),
  title: t('Approval'),
  prompt: '',
  timeoutMinutes: 1440,
})
