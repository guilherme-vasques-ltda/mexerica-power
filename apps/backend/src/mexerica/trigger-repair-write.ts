// Mexerica (MEP-1627): what a repair adds to the one write that changes a Trigger, so an approval
// covers a single version, runs out, and leaves its own mark on what it changed.
import { AppError } from '@/lib/errors'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { Filter } from 'mongodb'

export type RepairWrite = {
  /** Written with the change, so the repair later knows its own from anyone else's. */
  attempt: string
  /** The only revision the change was approved for. */
  revision: number
  /** Past it nothing is written, by the database's clock: a stalled call cannot land late. */
  before: Date
  /** Set by an undo: why the Trigger had stopped, which turning it on erased. */
  stopped?: { at: Date | null; reason: string | null }
}

export function assertRepairRevision(trigger: AgentTrigger, repair?: RepairWrite): void {
  if (repair && repair.revision !== (trigger.configRevision ?? 0))
    throw new AppError(409, 'trigger_changed', 'Trigger configuration changed; reload it and retry')
}

export const repairInTime = (repair?: RepairWrite): Filter<AgentTrigger> =>
  repair ? { $expr: { $lt: ['$$NOW', repair.before] } } : {}

export const repairMark = (repair: RepairWrite | undefined, now: Date): Partial<AgentTrigger> =>
  repair
    ? {
        lastRepair: { attempt: repair.attempt, at: now },
        ...(repair.stopped
          ? {
              autoPausedAt: repair.stopped.at ?? now,
              ...(repair.stopped.reason ? { autoPauseReason: repair.stopped.reason } : {}),
            }
          : {}),
      }
    : {}
