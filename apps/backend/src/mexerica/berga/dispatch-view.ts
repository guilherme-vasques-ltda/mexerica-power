import type { DeliveryLink } from './delivery-link'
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
  focusPending?: true
  steps: {
    index: number
    botId: string
    title: string
    status: BergaStepStatus
    delivery?: DeliveryLink
    blockedBy?: number[]
    sessionId?: string
    canOpenInterruptedTask?: true
    reason?: string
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
