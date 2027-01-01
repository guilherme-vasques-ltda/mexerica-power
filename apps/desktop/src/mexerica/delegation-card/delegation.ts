// The request a Berga handoff started, read from the tool's result to follow it in the chat.
import { parseTower } from '../berga/parse-tower.ts'
import { isConcludedStep } from '../berga/tower-model.ts'
import { payloadOf } from '../research/sources.ts'

import type { BergaRequest, TowerPage } from '../berga/contract.ts'
import type { BergaStep } from '../berga/step-types.ts'
import type { WorkStatus } from '../work-tree/workStatus.ts'

/** Mexerica's own tool, under each prefix a runtime gives it; another server's never matches. */
const TOOL = /^(?:(?:mcp(?:__|[._]))?nuphos-tools(?:__|[._]|: ))?berga_delegate$/u

type CardPart = { toolName: string; state?: string; output?: unknown }

/** The request as it was when Berga handed it out; null while it starts or when it failed. */
export function readDelegation(part: CardPart): BergaRequest | null {
  if (!TOOL.test(part.toolName) || part.state !== 'output-available') return null
  const [request] = parseTower({ items: [], requests: [payloadOf(part.output)] }).requests

  return request && request.steps.length > 0 ? request : null
}

export const isDelegationCardPart = (part: CardPart) => readDelegation(part) !== null

/** The work tree's states, and the one only a part of a request has. */
export type PartStatus = WorkStatus | 'skipped'

const BY_STATUS: Record<string, PartStatus> = {
  attention: 'waiting',
  pending: 'queued',
  queued: 'queued',
  starting: 'running',
  running: 'running',
  working: 'running',
  waiting: 'paused',
  ready: 'review',
  done: 'done',
  delivered: 'done',
  completed: 'done',
  blocked: 'blocked',
  failed: 'failed',
  stopped: 'stopped',
  cancelled: 'stopped',
  skipped: 'skipped',
}

export function partStatusOf(step: BergaStep): PartStatus {
  if (step.ceiling || step.status === 'attention') return 'waiting'
  if (step.usageHeld) return 'paused'
  if (step.outcome?.kind === 'blocked') return 'blocked'
  // Closed short of the goal: what comes next is the person's call.
  if (step.outcome && step.outcome.kind !== 'done') return 'waiting'
  if (isConcludedStep(step) && step.status !== 'skipped' && step.status !== 'cancelled')
    return 'done'

  if (step.status === 'running' && step.recoveryAttempted) return 'unconfirmed'

  return BY_STATUS[step.status] ?? 'unconfirmed'
}

const MOVING = new Set<PartStatus>(['queued', 'running', 'waiting', 'paused'])

/**
 * The Control tower's reading of the request. It lists only the latest ones: past those, what
 * was still moving at the handoff cannot be called running today.
 */
export function followedRequest(handed: BergaRequest, page: TowerPage | undefined): BergaRequest {
  if (!page) return handed
  const live = page.requests.find((request) => request.id === handed.id)

  if (live) return live
  // The tower was read before this handoff: the next reading brings it.
  if (Date.parse(page.asOf) < Date.parse(handed.createdAt)) return handed

  return {
    ...handed,
    steps: handed.steps.map((step) =>
      step.recoveryAttempted || MOVING.has(partStatusOf(step))
        ? {
            ...step,
            status: 'unknown',
            ceiling: undefined,
            usageHeld: undefined,
            blockedBy: undefined,
            recoveryAttempted: undefined,
          }
        : step,
    ),
  }
}

/** The request's cost, only when every part has a measured one. */
export function measuredCost(request: BergaRequest): number | undefined {
  let total = 0

  for (const { until } of request.steps) {
    if (until?.costUsd === undefined) return undefined
    total += until.costUsd
  }

  return total
}
