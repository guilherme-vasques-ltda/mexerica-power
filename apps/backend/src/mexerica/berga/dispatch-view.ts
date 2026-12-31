import type { CeilingWait } from './dispatch-ceiling'
import type { MethodWait } from './dispatch-method'
import type {
  BergaReasonCode,
  BergaRequestStatus,
  BergaRoute,
  BergaStepStatus,
  StoredStep,
} from './dispatch-store'
import type { BergaOutcomeKind } from './step-outcome'
import type { BergaUntilView } from './until/view'

export type BergaStepOutcomeView = {
  kind: BergaOutcomeKind
  summary: string
  evidence?: string
  remaining?: string
  at: string
}

export type BergaRequestView = {
  id: string
  title: string
  status: BergaRequestStatus
  createdAt: string
  updatedAt: string
  originSessionId: string
  canStop: boolean
  canInspectAdjustments?: true
  steps: {
    index: number
    botId: string
    title: string
    status: BergaStepStatus
    blockedBy?: number[]
    sessionId?: string
    canOpenInterruptedTask?: true
    reason?: string
    methodWait?: MethodWait
    /** A monthly ceiling keeps it from running; the receipt lets the person start it anyway. */
    ceiling?: CeilingWait & { started?: true }
    reviewer?: { requestedModel: string; confirmedModel: string | null }
    reasonCode?: BergaReasonCode
    outcome?: BergaStepOutcomeView
    /** The condition a repeating step waits for, its limits and its attempts; absent for any other step. */
    until?: BergaUntilView
    held?: true
    usageHeld?: true
    route?: Omit<BergaRoute, 'receiptId'>
  }[]
}

export function ceilingView({ status, ceilingWait, startedAt }: StoredStep) {
  return status === 'waiting' && ceilingWait
    ? { ceiling: { ...ceilingWait, ...(startedAt ? { started: true as const } : {}) } }
    : {}
}

/** Route details without the internal receipt; Berga reads the reason as text, the app as data. */
export function stepRouteView(route: BergaRoute, model = false): Omit<BergaRoute, 'receiptId'> {
  return {
    ...(route.runtimeId ? { runtimeId: route.runtimeId } : {}),
    ...(route.model ? { model: route.model } : {}),
    ...(route.effort ? { effort: route.effort } : {}),
    reason: route.reason,
    ...(route.choice && !model ? { choice: route.choice } : {}),
  }
}
