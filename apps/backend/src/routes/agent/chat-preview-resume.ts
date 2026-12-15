// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// POST /agent/chat arriving while a Claude Code turn is parked on a human
// decision: the body IS the decision (the desktop stamps approval/tool output
// onto the tool part, or the user simply answered), so resolve the wait and
// hand the new streamId to the run's replica instead of starting a turn.
import {
  listPendingPreviewWaits,
  resolvePreviewDecision,
} from '@/lib/claude-code-preview/decision-waiter'

import type { AgentChatBody, AgentRun } from './types'
import type { PreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import type { SessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'
import type { AppClick } from '@/mexerica/berga/autonomy-read-click'
import type { UIMessage } from 'ai'

type ToolPartLike = {
  type: string
  toolCallId?: string
  toolName?: string
  state?: string
  output?: unknown
  approval?: { id?: string; approved?: boolean; [key: string]: unknown }
}

function isToolPart(candidate: ToolPartLike): boolean {
  // AI SDK UI messages serialize statically named tools as `tool-<name>` and
  // dynamic tools as `dynamic-tool`. Keep accepting the legacy normalized
  // `tool` shape too, since persisted/older clients may still send it.
  return (
    candidate.type === 'tool' ||
    candidate.type === 'dynamic-tool' ||
    candidate.type.startsWith('tool-')
  )
}

function toolPartFor(messages: UIMessage[], wait: PreviewWait): ToolPartLike | undefined {
  const toolCallId = wait.kind === 'agent-permission' ? wait.ref : wait.waitId

  if (!toolCallId) return undefined
  for (let index = messages.length - 1; index >= 0; index--) {
    const part = (messages[index]?.parts as ToolPartLike[] | undefined)?.find((candidate) => {
      if (!isToolPart(candidate) || candidate.toolCallId !== toolCallId) return false

      return wait.kind !== 'agent-permission' || candidate.approval?.id === `openab:${wait.waitId}`
    })

    if (part) return part
  }

  return undefined
}

function approvalClick(
  body: AgentChatBody,
  part: ToolPartLike | undefined,
  wait: PreviewWait,
  click?: AppClick,
) {
  const last = body.messages.at(-1)

  if (
    body.resumeReason !== 'approval-decision' ||
    body.continueAfterInterruption !== true ||
    body.resume ||
    body.permissionMode === 'bypass' ||
    last?.role !== 'assistant' ||
    part?.state !== 'approval-responded' ||
    part.output !== undefined ||
    !last.parts.some((candidate) => candidate === part) ||
    part.approval?.source !== 'openab' ||
    typeof part.approval.approved !== 'boolean'
  )
    return

  return click?.(wait, part.approval.approved)
}

function decisionPayload(
  body: AgentChatBody,
  part: ToolPartLike | undefined,
  fromAgent: boolean,
): Record<string, unknown> {
  // An approval is its person's say-so: one a task or agent token sends approves nothing.
  const approved = fromAgent ? undefined : part?.approval?.approved
  const decision = approved ? 'approved' : 'rejected'

  return {
    ...(body.resumeReason ? { resumeReason: body.resumeReason } : {}),
    ...(approved === undefined ? {} : { decision }),
    ...(part?.output === undefined ? {} : { output: part.output }),
  }
}

/** Resolve only the wait explicitly named by the continuation’s last tool card. */
export async function resolvePreviewWaitFromChat(args: {
  userId: string
  sessionId: string
  streamId: string
  body: AgentChatBody
  appClick?: AppClick
  /** The runtime's snapshot lists every undecided wait; with none, there is nothing to answer. */
  snapshot?: SessionExecutionState
  /** Sent by a task or agent token rather than its person. */
  fromAgent?: boolean
}): Promise<PreviewWait | null> {
  const last = args.body.messages.at(-1)
  const reason = args.body.resumeReason

  if (args.body.resume || last?.role !== 'assistant' || !reason) return null
  if (args.snapshot?.schemaVersion === 2 && !args.snapshot.requests?.length) return null
  const pending = await listPendingPreviewWaits(args.userId, args.sessionId)

  const wait = pending.find((candidate) => {
    const part = toolPartFor([last], candidate)

    if (reason === 'client-tool')
      return (
        candidate.kind === 'client-tool' &&
        part?.state === 'output-available' &&
        part.output !== undefined
      )
    if (reason === 'permission-decision')
      return !args.fromAgent && candidate.kind === 'permission-grant' && part?.output !== undefined

    return (
      candidate.kind !== 'client-tool' &&
      part?.state === 'approval-responded' &&
      typeof part.approval?.approved === 'boolean'
    )
  })

  if (!wait) return null
  const part = toolPartFor([last], wait)
  const clicked = args.fromAgent ? undefined : approvalClick(args.body, part, wait, args.appClick)
  const resolved = await resolvePreviewDecision({
    userId: args.userId,
    sessionId: args.sessionId,
    waitId: wait.waitId,
    payload: { ...decisionPayload(args.body, part, args.fromAgent === true), ...clicked },
    streamId: args.streamId,
  })

  return resolved ? wait : null
}

/** The continuation run, once the turn's replica has adopted the streamId. */
export async function awaitAdoptedPreviewRun(
  userId: string,
  streamId: string,
  timeoutMs = 5_000,
): Promise<AgentRun | null> {
  // Lazy: the run registry sits in the routes/agent import cycle, which only
  // resolves when entered from the route module.
  const { agentRunKey, agentRuns } = await import('./run-registry')
  const deadline = Date.now() + timeoutMs

  for (;;) {
    const run = agentRuns.get(agentRunKey(userId, streamId))

    if (run) return run
    if (Date.now() >= deadline) return null
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}
