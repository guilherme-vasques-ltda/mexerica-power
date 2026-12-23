// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { callJson, teamQuery } from './http.ts'

import type {
  ApprovalExplanation,
  NativeCuaApprovalSummary,
  ToolApprovalIdentity,
  ToolApprovalResult,
} from '../../src/api/agent-chat-types.ts'

const EXPLAIN_TIMEOUT_MS = 75_000

export function nativeCuaSummary(
  sessionId: string,
  approvalId: string,
  teamId?: string,
): Promise<{ summary: NativeCuaApprovalSummary }> {
  return callJson(
    'GET',
    `/agent/conversations/${encodeURIComponent(sessionId)}/tool-approvals/${encodeURIComponent(approvalId)}${teamQuery(teamId)}`,
  )
}

export function resolveDecision(
  sessionId: string,
  toolCallId: string,
  teamId?: string,
  resolution: 'answered' | 'dismissed' = 'answered',
  reason?: string,
): Promise<{ ok: boolean; resolved: boolean }> {
  return callJson(
    'POST',
    `/agent/conversations/${encodeURIComponent(sessionId)}/decisions/${encodeURIComponent(toolCallId)}/resolve${teamQuery(teamId)}`,
    { resolution, ...(reason ? { reason } : {}) },
  )
}

/** The owner allows or rejects a tool call their conversation's turn waits on, outside its panel. */
export function decideToolApproval(
  sessionId: string,
  toolCallId: string,
  teamId: string | undefined,
  decision: 'allow' | 'reject',
  identity?: ToolApprovalIdentity,
): Promise<ToolApprovalResult> {
  return callJson(
    'POST',
    `/agent/conversations/${encodeURIComponent(sessionId)}/tool-approvals/${encodeURIComponent(toolCallId)}${teamQuery(teamId)}`,
    { decision, ...identity },
  )
}

/** Mexerica (MEP-1740): asks for an open question in other words; it is not answered. */
export function explainDecision(
  sessionId: string,
  requestId: string,
  teamId: string | undefined,
): Promise<{ ok: boolean }> {
  return callJson(
    'POST',
    `/agent/conversations/${encodeURIComponent(sessionId)}/decisions/${encodeURIComponent(requestId)}/explain${teamQuery(teamId)}`,
    {},
  )
}

/** Mexerica (MEP-1830): a waiting tool call in plain words; it is neither allowed nor rejected. */
export function explainToolApproval(
  sessionId: string,
  waitId: string,
  teamId: string | undefined,
  locale: string,
): Promise<ApprovalExplanation> {
  const query = teamQuery(teamId)

  return callJson(
    'POST',
    `/agent/conversations/${encodeURIComponent(sessionId)}/tool-approvals/${encodeURIComponent(waitId)}/explain${query}${query ? '&' : '?'}locale=${encodeURIComponent(locale)}`,
    {},
    // An AI writes it: the server gives it a minute.
    EXPLAIN_TIMEOUT_MS,
  )
}

/** The owner sets an open question aside until `until` (ISO), or brings it back with null. */
export function snoozeDecision(
  sessionId: string,
  requestId: string,
  teamId: string | undefined,
  until: string | null,
): Promise<{ ok: boolean; snoozedUntil: string | null }> {
  return callJson(
    'POST',
    `/agent/conversations/${encodeURIComponent(sessionId)}/decisions/${encodeURIComponent(requestId)}/snooze${teamQuery(teamId)}`,
    { until },
  )
}

/** A person's answer to a question: the server wakes the asking agent with it; no message is sent. */
export type DecisionAnswer = {
  choices?: string[]
  text?: string
  questions?: { choices?: string[]; text?: string }[]
  /** Given in the Inbox: its record in the chat says so. */
  answeredIn?: 'inbox'
  /** Mexerica: the earlier question whose answer Berga suggested and the person confirmed. */
  suggestedFrom?: string
  /** Mexerica: the revision of the question it answers, as the card showed it. */
  revision?: number
}

export function answerDecision(
  sessionId: string,
  requestId: string,
  teamId: string | undefined,
  answer: DecisionAnswer,
): Promise<{ ok: boolean }> {
  return callJson(
    'POST',
    `/agent/conversations/${encodeURIComponent(sessionId)}/decisions/${encodeURIComponent(requestId)}/answer${teamQuery(teamId)}`,
    answer,
  )
}
