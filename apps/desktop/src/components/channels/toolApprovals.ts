// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isToolApproval } from '../../lib/runtimeExecution.ts'
import {
  approvalTitle,
  approvalToolTitle,
  isWithheldInput,
} from '../../mexerica/chat/approval-copy.ts'
import { approvalMarks } from '../../mexerica/outside-signals/approval-marks.ts'

import type { AgentApprovalCard } from '../../api/agent-input-request'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'
import type { ToolRisk } from '../../mexerica/outside-signals/tool-risk.ts'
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
  /** When it was asked, epoch milliseconds. */
  at: number
  persistent?: true
  /** The server can say it in plain words (MEP-1830). */
  explainable?: true
  timedOut?: true
  /** Mexerica: the durations the server offers for this read (plan-status-approval). */
  planStatus?: unknown
}

/**
 * The tool approvals a Bot's turn waits on, as its runtime reports them, the
 * oldest first. Each names the tool call it holds, whose title says what it runs.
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

      return {
        waitId: request.waitId,
        toolCallId: request.ref!,
        title: approvalTitle(title, input),
        description: (tool?.description ?? (typeof said === 'string' ? said : ''))?.trim() ?? '',
        // The title already says the action, and the tool's name is all the input has left.
        input: title === 'local_cua' && isWithheldInput(input) ? undefined : input,
        ...approvalMarks(request.toolCall),
        at: request.createdAt,
        ...(request.toolCall?.planStatus !== undefined && {
          planStatus: request.toolCall.planStatus,
        }),
        ...(byId.has(request.waitId) && { persistent: true as const }),
        ...(byId.get(request.waitId)?.explainable === true && { explainable: true as const }),
      }
    })
  const late = (cards ?? [])
    .filter((card) => card.status === 'timed_out' && card.canAnswer)
    .map((card): PendingToolApproval => {
      const tool = tools.find((candidate) => candidate.id === card.toolCallId)

      return {
        waitId: card.waitId,
        toolCallId: card.toolCallId,
        title: tool?.title ? approvalTitle(tool.title) : approvalToolTitle(card.toolName),
        description: tool?.description ?? '',
        at: Date.parse(card.askedAt),
        persistent: true,
        timedOut: true,
      }
    })

  return [...live, ...late].sort((a, b) => a.at - b.at)
}
