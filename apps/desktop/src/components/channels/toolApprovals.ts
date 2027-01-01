// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isToolApproval } from '../../lib/runtimeExecution.ts'
import {
  approvalTitle,
  approvalToolTitle,
  isWithheldInput,
} from '../../mexerica/chat/approval-copy.ts'
import { approvalMarks } from '../../mexerica/outside-signals/approval-marks.ts'
import { paymentAction } from '../../mexerica/payment-card/payment.ts'
import { paymentField } from '../../mexerica/payment-card/payment-field.ts'

import type { AgentApprovalCard } from '../../api/agent-input-request'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'
import type { ToolRisk } from '../../mexerica/outside-signals/tool-risk.ts'
import type { Payment } from '../../mexerica/payment-card/payment-field.ts'
import type { AutomationOffer } from '../../mexerica/trigger-editor/automationAction.ts'

/** A tool call the Bot's turn waits on, for its owner to allow or reject. */
export type PendingToolApproval = {
  waitId: string
  toolCallId: string
  title: string
  /** What the agent said the call is for. */
  description: string
  /** What the call was given, as the Task panel's Input shows it. */
  input?: unknown
  /** Mexerica: why the external tool deserves attention. */
  risk?: ToolRisk
  /** Mexerica: what the owner may allow this automation for good (MEP-1790). */
  automation?: AutomationOffer
  /** Mexerica: what it pays, as the server read it from the call. */
  payment?: Payment
  /** When it was asked, epoch milliseconds. */
  at: number
  persistent?: true
  /** The server can say it in plain words (MEP-1830). */
  explainable?: true
  /** Only the persisted request is available; read its call before showing approval. */
  needsDetails?: true
  timedOut?: true
  /** The server can have the Bot ask again, allowing nothing. */
  askAgain?: true
  /** Mexerica: the durations the server offers for this read (plan-status-approval). */
  planStatus?: unknown
}

/**
 * The runtime's requests and the conversation's records, oldest first. A stored decision takes
 * precedence over a stale runtime snapshot. Waiting records also survive gaps in the snapshot.
 */
export function pendingToolApprovals(
  runtimeState: RuntimeExecution | undefined,
  cards?: readonly AgentApprovalCard[],
): PendingToolApproval[] {
  const tools = runtimeState?.tools ?? []

  const byId = new Map(cards?.map((card) => [card.waitId, card]))
  const live = (runtimeState?.requests ?? [])
    .filter(isToolApproval)
    .filter((request) => {
      const card = byId.get(request.waitId)

      return !card || (card.canAnswer && card.status === 'waiting')
    })
    .map((request) => {
      const tool = tools.find((candidate) => candidate.id === request.ref)
      const input = request.toolCall?.input
      const title = (request.toolCall?.title ?? tool?.title)?.trim() ?? ''
      const said = (input as { description?: unknown } | null | undefined)?.description
      const marks = approvalMarks(request.toolCall)

      return {
        waitId: request.waitId,
        toolCallId: request.ref!,
        title: marks.payment ? paymentAction(marks.payment) : approvalTitle(title, input),
        description: (tool?.description ?? (typeof said === 'string' ? said : ''))?.trim() ?? '',
        // The title already says the action, and the tool's name is all the input has left.
        input: title === 'local_cua' && isWithheldInput(input) ? undefined : input,
        ...marks,
        at: request.createdAt,
        ...(request.toolCall?.planStatus !== undefined && {
          planStatus: request.toolCall.planStatus,
        }),
        ...(byId.has(request.waitId) && { persistent: true as const }),
        ...(byId.get(request.waitId)?.explainable === true && { explainable: true as const }),
        ...(byId.get(request.waitId)?.askAgain === true && { askAgain: true as const }),
      }
    })
  const approvals = new Map<string, PendingToolApproval>(live.map((entry) => [entry.waitId, entry]))

  for (const card of cards ?? []) {
    if (!card.canAnswer || approvals.has(card.waitId)) continue
    if (card.status === 'timed_out') approvals.set(card.waitId, expiredApproval(card, tools))
    if (card.status === 'waiting')
      approvals.set(card.waitId, { ...recordedApproval(card, tools), needsDetails: true })
  }

  return [...approvals.values()].sort((a, b) => a.at - b.at)
}

/** The input as the server's record kept it; the rest is JSON unless it was cut. */
function recordedInput({ command, input }: NonNullable<AgentApprovalCard['action']>): unknown {
  let rest: unknown = input

  try {
    if (input) rest = JSON.parse(input)
  } catch {
    // Cut, so it stays as text.
  }
  if (!command) return rest
  if (rest && typeof rest === 'object') return { ...rest, command }

  return rest ? { input: rest, command } : { command }
}

/** The label a conversation keeps for a request when its runtime is unavailable. */
function recordedApproval(
  card: AgentApprovalCard,
  tools: NonNullable<RuntimeExecution['tools']>,
): PendingToolApproval {
  const tool = tools.find((candidate) => candidate.id === card.toolCallId)
  const input = card.action && recordedInput(card.action)
  const title = card.action?.title ?? tool?.title
  const paid = paymentField(card.action?.payment)

  return {
    waitId: card.waitId,
    toolCallId: card.toolCallId,
    title: paid.payment
      ? paymentAction(paid.payment)
      : title
        ? approvalTitle(title, input)
        : approvalToolTitle(card.toolName),
    description: card.action?.description ?? tool?.description ?? '',
    ...(input !== undefined && !isWithheldInput(input) && { input }),
    ...paid,
    at: Date.parse(card.askedAt),
    persistent: true,
    ...(card.explainable && { explainable: true as const }),
    ...(card.askAgain && { askAgain: true as const }),
  }
}

/** A request nobody answered in time, told from what the server kept with its card. */
export function expiredApproval(
  card: AgentApprovalCard,
  tools: NonNullable<RuntimeExecution['tools']> = [],
): PendingToolApproval & { timedOut: true } {
  return { ...recordedApproval(card, tools), timedOut: true }
}

/** The ones that still wait: an expired request is over, and is never counted as waiting. */
export const waitingToolApprovals = (...args: Parameters<typeof pendingToolApprovals>) =>
  pendingToolApprovals(...args).filter(({ timedOut }) => !timedOut)
