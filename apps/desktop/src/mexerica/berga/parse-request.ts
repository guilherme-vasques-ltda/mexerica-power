import { parseDelivery } from './parse-delivery.ts'
import { parseOutcome, parseReviewer } from './parse-outcome.ts'
import { isRaw, list, optional, text } from './parse-raw.ts'
import { parseStepDependencies } from './parse-step-dependencies.ts'
import { parseUntil } from './parse-until.ts'

import type { Raw } from './parse-raw.ts'
import type { BergaRequest } from './types.ts'

function count(value: unknown, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max
}

function parsePause(value: unknown, id: string): BergaRequest['pause'] {
  if (!isRaw(value) || value.id !== id) return
  const {
    revision,
    state,
    pendingCount,
    startingCount,
    runningCount,
    waitingCount,
    uncertainCount,
  } = value

  if (state !== 'running' && state !== 'pausing' && state !== 'paused') return

  if (
    !count(revision) ||
    !count(pendingCount) ||
    !count(startingCount) ||
    !count(runningCount) ||
    !count(waitingCount) ||
    !count(uncertainCount)
  )
    return

  return {
    id,
    revision,
    state,
    pendingCount,
    startingCount,
    runningCount,
    waitingCount,
    uncertainCount,
  }
}

export function parseRequest(raw: Raw, enabled: boolean): BergaRequest | null {
  const requestId = text(raw.id)

  if (!requestId) return null
  const pause = enabled && raw.status === 'running' ? parsePause(raw.pause, requestId) : undefined

  return {
    ...(pause ? { pause } : {}),
    ...(raw.focusPending === true ? { focusPending: true as const } : {}),
    id: requestId,
    title: text(raw.title) ?? '',
    status: text(raw.status) ?? '',
    createdAt: text(raw.createdAt) ?? '',
    originSessionId: text(raw.originSessionId) ?? '',
    canStop: raw.canStop === true,
    ...(raw.canInspectAdjustments === true ? { canInspectAdjustments: true } : {}),
    steps: list(raw.steps).map((step) => {
      const outcome = parseOutcome(step.outcome)
      const reviewer = parseReviewer(step.reviewer)
      const delivery = parseDelivery(step.delivery)
      const until = parseUntil(step.until)

      return optional(
        {
          ...parseStepDependencies(
            step,
            raw.status === 'running' && (!pause || pause.state === 'running'),
          ),
          botId: text(step.botId) ?? '',
          ...(isRaw(step.route) && text(step.route.reason)
            ? { routingReason: text(step.route.reason) }
            : {}),
          ...(step.reasonCode === 'stalled_after_retry' || step.reasonCode === 'missing_outcome'
            ? { reasonCode: step.reasonCode }
            : {}),
          ...(outcome ? { outcome } : {}),
          ...(reviewer ? { reviewer } : {}),
          ...(delivery ? { delivery } : {}),
          ...(until ? { until } : {}),
          ...(step.held === true ? { held: true } : {}),
          ...(raw.status === 'running' &&
          step.status === 'running' &&
          step.usageHeld === true &&
          !outcome
            ? { usageHeld: true as const }
            : {}),
          title: text(step.title) ?? '',
          status: text(step.status) ?? '',
        },
        step,
        ['sessionId', 'reason'],
      )
    }),
  }
}
