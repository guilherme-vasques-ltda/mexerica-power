import { isRaw, optional, text } from './parse-raw.ts'

import type { Raw } from './parse-raw.ts'
import type { BergaLoopControlOperation, BergaLoopControlSummary, BergaProposal } from './types.ts'

function parseLoopSummary(raw: unknown): BergaLoopControlSummary | undefined {
  if (!isRaw(raw)) return undefined
  const reason = text(raw.reason)
  const status = text(raw.status)
  const deadlineAt = text(raw.deadlineAt)

  if (
    !reason ||
    !status ||
    !deadlineAt ||
    typeof raw.checks !== 'number' ||
    typeof raw.maxChecks !== 'number'
  ) {
    return undefined
  }

  return {
    reason,
    status,
    checks: raw.checks,
    maxChecks: raw.maxChecks,
    nextCheckAt: text(raw.nextCheckAt) ?? null,
    deadlineAt,
  }
}

function isLoopOperation(value: unknown): value is BergaLoopControlOperation {
  return value === 'pause' || value === 'resume' || value === 'cancel'
}

/** Parses a `bot` or `handoff` Tower proposal, ignoring `loop_control` entries in the legacy list. */
export function parseProposal(raw: Raw): BergaProposal | null {
  const proposalId = text(raw.id)

  if (!proposalId || raw.kind === 'loop_control') return null
  const proposal: BergaProposal = {
    id: proposalId,
    name: text(raw.name) ?? '',
    role: text(raw.role) ?? '',
    createdAt: text(raw.createdAt) ?? '',
    ...(raw.kind === 'bot' || raw.kind === 'handoff'
      ? { kind: raw.kind === 'bot' ? 'bot' : 'handoff' }
      : {}),
  }

  return optional(proposal, raw, [
    'botId',
    'originSessionId',
    'originChannelId',
    'avatar',
    'summary',
  ])
}

/** Parses a `loop_control` proposal from the dedicated `loopProposals` Tower field. */
export function parseLoopProposal(raw: Raw): BergaProposal | null {
  const proposalId = text(raw.id)
  const loopId = text(raw.loopId)

  if (!proposalId || raw.kind !== 'loop_control' || !isLoopOperation(raw.operation) || !loopId) {
    return null
  }
  const loopSummary = parseLoopSummary(raw.summary)
  const proposal: BergaProposal = {
    id: proposalId,
    name: text(raw.name) ?? loopSummary?.reason ?? '',
    role: text(raw.role) ?? '',
    createdAt: text(raw.createdAt) ?? '',
    kind: 'loop_control',
    operation: raw.operation,
    loopId,
    ...(loopSummary ? { loopSummary } : {}),
  }

  return optional(proposal, raw, ['originSessionId'])
}
