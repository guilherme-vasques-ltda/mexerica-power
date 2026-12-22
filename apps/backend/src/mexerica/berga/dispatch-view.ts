import type {
  BergaReasonCode,
  BergaRequestStatus,
  BergaRoute,
  BergaStepStatus,
} from './dispatch-store'
import type { BergaOutcomeKind } from './step-outcome'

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
  steps: {
    index: number
    botId: string
    title: string
    status: BergaStepStatus
    sessionId?: string
    canOpenInterruptedTask?: true
    reason?: string
    reasonCode?: BergaReasonCode
    outcome?: BergaStepOutcomeView
    held?: true
    route?: Omit<BergaRoute, 'receiptId'>
  }[]
}
