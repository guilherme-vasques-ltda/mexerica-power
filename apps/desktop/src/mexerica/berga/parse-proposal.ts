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

/** Parses one Tower proposal entry, dropping malformed `loop_control` items instead of showing them as Bots. */
export function parseProposal(raw: Raw): BergaProposal | null {
  const proposalId = text(raw.id)

  if (!proposalId) return null
  if (raw.kind === 'loop_control') {
    const loopId = text(raw.loopId)

    if (!isLoopOperation(raw.operation) || !loopId) return null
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
  const proposal: BergaProposal = {
    id: proposalId,
    name: text(raw.name) ?? '',
    role: text(raw.role) ?? '',
    createdAt: text(raw.createdAt) ?? '',
    ...(raw.kind === 'bot' || raw.kind === 'handoff'
      ? { kind: raw.kind === 'bot' ? 'bot' : 'handoff' }
      : {}),
  }

  return optional(proposal, raw, ['botId', 'originSessionId', 'avatar', 'summary'])
}
