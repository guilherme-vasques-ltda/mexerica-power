import type { MethodWait } from './dispatch-method'
import type {
  BergaReasonCode,
  BergaRequestStatus,
  BergaRoute,
  BergaStepStatus,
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
