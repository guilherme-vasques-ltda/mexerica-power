import { config } from '@/config'

import type { StoredConsultation } from './consultation'
import type { CeilingWait } from './dispatch-ceiling'
import type { MethodWait } from './dispatch-method'
import type {
  BergaReasonCode,
  BergaRequestStatus,
  BergaRoute,
  BergaStepStatus,
  StoredStep,
} from './dispatch-store'
import type { ProjectOfStep } from './project-bots'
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
    project?: ProjectOfStep
    status: BergaStepStatus
    blockedBy?: number[]
    /** A recovery was claimed; this does not confirm the task restarted. */
    recoveryAttempted?: true
    recoveryResponded?: true
    sessionId?: string
    canOpenInterruptedTask?: true
    /** This step alone can be stopped now. */
    canStop?: true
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
