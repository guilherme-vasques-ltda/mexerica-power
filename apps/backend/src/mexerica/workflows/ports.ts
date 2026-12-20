// Workflows (MEP-1389): stage dispatch ports. Slice 2 swaps the agent_step and notify runners for
// real dispatch; the gate runner is wired to the scheduled gate evaluator.
import { evaluateScheduledGate } from '@/mexerica/scheduled-gate'

import type { AgentStepStage, GateCheckStage, NotifyStage, StageOutcome } from './policy'
import type { WorkflowRun } from './store'

export type RunnerResult = {
  outcome: StageOutcome
  output?: string
  tokens?: number
  reason?: string
}

export type AgentRunnerResult = { started: true } | RunnerResult

export type StageRunners = {
  agentStep: (
    run: WorkflowRun,
    stage: AgentStepStage,
    effectKey: string,
  ) => Promise<AgentRunnerResult>
  gateCheck: (run: WorkflowRun, stage: GateCheckStage, effectKey: string) => Promise<RunnerResult>
  notify: (run: WorkflowRun, stage: NotifyStage, effectKey: string) => Promise<RunnerResult>
}

export const defaultStageRunners: StageRunners = {
  agentStep: () => Promise.resolve({ outcome: 'block', reason: 'not_wired' }),
  async gateCheck(run, stage) {
    const result = await evaluateScheduledGate(stage.gate, {
      ownerUserId: run.startedBy,
      source: 'workflow',
      sourceId: run._id.toHexString(),
    })

    if (result.errored) return { outcome: 'block', reason: result.reason }
    if (result.decision === 'pass') return { outcome: 'advance' }

    return { outcome: 'retry' }
  },
  notify: () => Promise.resolve({ outcome: 'block', reason: 'not_wired' }),
}

let current: StageRunners = defaultStageRunners

export const getStageRunners = (): StageRunners => current

export function setStageRunners(runners: StageRunners): void {
  current = runners
}

export function resetStageRunners(): void {
  current = defaultStageRunners
}
