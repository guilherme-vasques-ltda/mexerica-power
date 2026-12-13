// The chat approval card for standing computer access (MEP-393): the owner answers in the
// conversation, never on the Mac. No answer means no call. There is deliberately no
// Full Access path here: a switch or a real "yes" in the chat is the only way through.
import { randomUUID } from 'node:crypto'

import { expirePreviewWait, registerPreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import { OPENAB_PERMISSION_DECISION_TIMEOUT_MS } from '@/lib/claude-code-preview/openab-permission-bridge'
import { awaitDecisionOnce } from '@/lib/claude-code-preview/preview-tools/decision-wait'
import { publishPreviewFrame } from '@/lib/claude-code-preview/run-frame-bridge'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { PreviewWaitKind } from '@/lib/claude-code-preview/decision-waiter'

export type AccessKind = 'screen' | 'apps' | 'terminal'

type CardCtx = Pick<PreviewToolContext, 'userId' | 'sessionId' | 'conversationOwnerUserId'>

export type AccessCardDeps = {
  publish: (ctx: CardCtx, frame: Record<string, unknown>) => Promise<void>
  register: (args: {
    userId: string
    sessionId: string
    waitId: string
    kind: PreviewWaitKind
  }) => Promise<unknown>
  awaitDecision: (args: {
    userId: string
    sessionId: string
    waitId: string
    kind: PreviewWaitKind
    timeoutMs?: number
  }) => Promise<
    | { status: 'decided'; decision: { payload: Record<string, unknown> } }
    | { status: 'unanswered'; payload: Record<string, unknown>; cardText: string }
  >
  timeoutMs: number
  expire: (args: { userId: string; sessionId: string; waitId: string }) => Promise<void>
}

const defaultDeps: AccessCardDeps = {
  publish: (ctx, frame) => publishPreviewFrame(ctx, frame),
  register: (args) => registerPreviewWait(args),
  awaitDecision: (args) => awaitDecisionOnce(args),
  timeoutMs: OPENAB_PERMISSION_DECISION_TIMEOUT_MS,
  expire: (args) => expirePreviewWait(args),
}

/** What the owner is asked, in the chat: the access, on this computer. */
export function accessCardTitle(kind: AccessKind, label: string, toolLabel: string): string {
  const what =
    kind === 'terminal'
      ? 'use the terminal on'
      : kind === 'screen'
        ? 'see the screen of'
        : 'operate apps on'

  return `Can I ${what} ${label}? (${toolLabel})`
}

export function notGrantedText(kind: string, toolLabel: string): string {
  return kind === 'terminal'
    ? `${toolLabel} was not approved for this computer, so nothing ran.`
    : `Computer access was not approved for ${toolLabel} on this computer, so nothing ran.`
}

export type AccessCardArgs = {
  ctx: PreviewToolContext
  deviceId: string
  kind: AccessKind
  toolLabel: string
  label: string
}

export type AccessCardFn = (args: AccessCardArgs) => Promise<boolean>

/**
 * Asks in the chat and parks until the actor answers. The wait belongs to the actor
 * (`ctx.userId`), never to the conversation's owner, so a shared conversation neither
 * inherits the owner's answer nor their Full Access.
 */
export async function askChatCard(
  ctx: CardCtx,
  input: {
    toolName: string
    line: string
    deviceId: string
    access: AccessKind | 'command'
  },
  deps: AccessCardDeps = defaultDeps,
): Promise<boolean> {
  // One wait per question: a reused id would resurrect the last answer for up to
  // six hours after the owner switched access off or stopped the turn.
  const waitId = `nuphos-${randomUUID()}`
  const publish = (frame: Record<string, unknown>) => deps.publish(ctx, frame).catch(() => {})

  await publish({
    type: 'tool-input-available',
    toolCallId: waitId,
    toolName: input.toolName,
    input: { title: input.line, deviceId: input.deviceId, access: input.access },
  })
  await deps.register({
    userId: ctx.userId,
    sessionId: ctx.sessionId,
    waitId,
    kind: 'authorization-rule',
  })
  await publish({ type: 'tool-approval-request', approvalId: waitId })
  const outcome = await deps.awaitDecision({
    userId: ctx.userId,
    sessionId: ctx.sessionId,
    waitId,
    kind: 'authorization-rule',
    timeoutMs: deps.timeoutMs,
  })
  const approved = outcome.status === 'decided' && outcome.decision.payload.decision === 'approved'

  await publish(
    approved
      ? { type: 'tool-output-available', toolCallId: waitId, output: { approved } }
      : { type: 'tool-output-error', toolCallId: waitId, errorText: 'Not approved' },
  )
  // The answer belongs to this question only: drop the wait so nothing can replay it.
  await deps.expire({ userId: ctx.userId, sessionId: ctx.sessionId, waitId }).catch(() => {})

  return approved
}

/** The standing-access question: one card per access kind and computer. */
export function askAccessCard(
  args: AccessCardArgs,
  deps: AccessCardDeps = defaultDeps,
): Promise<boolean> {
  return askChatCard(
    args.ctx,
    {
      toolName: args.kind === 'terminal' ? 'local_terminal' : 'local_cua',
      line: accessCardTitle(args.kind, args.label, args.toolLabel),
      deviceId: args.deviceId,
      access: args.kind,
    },
    deps,
  )
}
