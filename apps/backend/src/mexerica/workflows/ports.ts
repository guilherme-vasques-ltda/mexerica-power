// Workflows (MEP-1389): stage dispatch ports. Slice 2 swaps the agent_step and notify runners for
// real dispatch; the gate runner is wired to the scheduled gate evaluator.
import { evaluateScheduledGate } from '@/mexerica/scheduled-gate'

import { openRepair } from './repair/flow'

import type {
  AgentStepStage,
  GateCheckStage,
  NotifyStage,
  RepairActionStage,
  StageDef,
  StageOutcome,
} from './policy'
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
  repairAction: (
    run: WorkflowRun,
    stage: RepairActionStage,
    effectKey: string,
  ) => Promise<AgentRunnerResult>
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

    return { outcome: 'wait' }
  },
  notify: () => Promise.resolve({ outcome: 'block', reason: 'not_wired' }),
  async repairAction(run, stage) {
    await openRepair(run, stage, new Date())

    return { started: true }
  },
}

let current: StageRunners = defaultStageRunners

export const getStageRunners = (): StageRunners => current

export function setStageRunners(runners: StageRunners): void {
  current = runners
}

export function resetStageRunners(): void {
  current = defaultStageRunners
}

/** The one place a claimed stage meets its runner. `started` means its result comes later. */
export function runStage(
  run: WorkflowRun,
  stage: Exclude<StageDef, { kind: 'human_approval' }>,
  effectKey: string,
): Promise<AgentRunnerResult> {
  switch (stage.kind) {
    case 'agent_step':
      return current.agentStep(run, stage, effectKey)
    case 'gate_check':
      return current.gateCheck(run, stage, effectKey)
    case 'notify':
      return current.notify(run, stage, effectKey)
    case 'repair_action':
      return current.repairAction(run, stage, effectKey)
  }
}
