// Workflows (MEP-1627): what every repair action implements. The flow owns the order, the approval
// and the crash rules; an action only reads its target, changes it and changes it back.
import { automationResume } from './automation-resume'

import type { RepairActionCode, RepairPreview, RepairTarget } from './types'

/** Who approved, passed on so the target's own rules still apply. */
export type RepairActor = { userId: string; teamId: string; agentCaller?: true }

/** `before`: as it was found. `after`: as the action leaves it. */
export type RepairReading = { at: 'before' | 'after'; version: number }

export type RepairAction = {
  /** What would change, or why it cannot be offered now. Reads only. */
  preview: (target: RepairTarget) => Promise<RepairPreview | { unavailable: string }>
  /** The target's real state; null when it is gone. Reads only. */
  read: (target: RepairTarget) => Promise<RepairReading | null>
  /** Applies the change on exactly `version` or throws `trigger_changed`. */
  execute: (target: RepairTarget, version: number, actor: RepairActor) => Promise<void>
  /** Whether the change did its job since `since`. `stopped`: the target left the state. Reads only. */
  proof: (
    target: RepairTarget,
    since: Date,
  ) => Promise<{ result: 'pending' | 'passed' | 'failed' | 'stopped'; at?: Date }>
  /** Takes the change back on exactly `version` or throws. Absent when nothing can be taken back. */
  undo?: (target: RepairTarget, version: number, actor: RepairActor) => Promise<void>
}

const live: Record<RepairActionCode, RepairAction> = { automation_resume: automationResume }
let current: Record<string, RepairAction> = live

/** Only a code of the closed list resolves; anything else has nothing to run. */
export function repairAction(code: string): RepairAction {
  const action = Object.hasOwn(current, code) ? current[code] : undefined

  if (!action) throw new Error('Unknown repair action')

  return action
}

export function setRepairActions(actions: Record<string, RepairAction>): void {
  current = actions
}

export function resetRepairActions(): void {
  current = live
}
