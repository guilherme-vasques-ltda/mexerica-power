// Workflows (MEP-1627): what every repair action implements. The flow owns the order, the approval
// and the crash rules; an action only reads its target, changes it and changes it back.
import { automationResume } from './automation-resume'

import type { RepairActionCode, RepairPreview, RepairTarget } from './types'

/** Who approved, passed on so the target's own rules still apply. */
export type RepairActor = { userId: string; teamId: string; agentCaller?: true }

/** `before`: as it was found. `after`: as the action leaves it. `attempt`: the last try that wrote. */
export type RepairReading = { at: 'before' | 'after'; version: number; attempt?: string }

/** One try: good for exactly `version`, writes nothing past `before`, and signs what it writes. */
export type RepairOrder = { version: number; attempt: string; before: Date }

export type RepairAction = {
  /** What would change, or why it cannot be offered now. Reads only. */
  preview: (target: RepairTarget) => Promise<RepairPreview | { unavailable: string }>
  /** The target's real state; null when it is gone. Reads only. */
  read: (target: RepairTarget) => Promise<RepairReading | null>
  /** Applies the change as ordered or throws; `trigger_changed` when the version or time is past. */
  execute: (target: RepairTarget, order: RepairOrder, actor: RepairActor) => Promise<void>
  /** Whether that try did its job since it applied. `stopped`: the target left the state. Reads only. */
  proof: (
    target: RepairTarget,
    attempt: string,
  ) => Promise<{ result: 'pending' | 'passed' | 'failed' | 'stopped'; at?: Date }>
  /** Puts back what `found` showed, as ordered, or throws. Absent when nothing can be taken back. */
  undo?: (
    target: RepairTarget,
    order: RepairOrder,
    actor: RepairActor,
    found: RepairPreview | null,
  ) => Promise<void>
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
