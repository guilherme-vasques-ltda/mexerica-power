import { config } from '@/config'

import type { StoredConsultation } from './consultation'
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

export type BergaConsultationView = {
  id: string
  to: string
  conversation: { id: string; title: string; kind: 'direct' | 'room' }
  text: string
  answerBy: string
  approvedAt?: string
  /** `late` when the step had already ended: it is kept there and nothing starts because of it. */
  answer?: { text: string; at: string; late: boolean }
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
    consultation?: BergaConsultationView
  }[]
}

/** For the person only: what an outsider wrote is never handed to Berga as its own context. */
export function consultationView(consultation: StoredConsultation | undefined): {
  consultation?: BergaConsultationView
} {
  if (!consultation || !config.mexericaBergaConsultation) return {}
  const { id, to, channel, title, kind, text, answerBy, approvedAt, answer } = consultation

  return {
    consultation: {
      id,
      to,
      conversation: { id: channel, title, kind },
      text,
      answerBy: answerBy.toISOString(),
      ...(approvedAt ? { approvedAt: approvedAt.toISOString() } : {}),
      ...(answer ? { answer: { ...answer, at: answer.at.toISOString() } } : {}),
    },
  }
}

/** Route details without the internal receipt that proves which route was set. */
export function stepRouteView(route: BergaRoute): Omit<BergaRoute, 'receiptId'> {
  return {
    ...(route.runtimeId ? { runtimeId: route.runtimeId } : {}),
    ...(route.model ? { model: route.model } : {}),
    ...(route.effort ? { effort: route.effort } : {}),
    reason: route.reason,
  }
}
