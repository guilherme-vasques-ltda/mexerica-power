// The chat approval card for standing computer access (MEP-393): the owner answers in the
// conversation, never on the Mac. No answer means no call. There is deliberately no
// Full Access path here: a switch or a real "yes" in the chat is the only way through.
import { randomUUID } from 'node:crypto'

import { previewToolCall, registerPreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import { OPENAB_PERMISSION_DECISION_TIMEOUT_MS } from '@/lib/claude-code-preview/openab-permission-bridge'
import { awaitDecisionOnce } from '@/lib/claude-code-preview/preview-tools/decision-wait'
import { publishPreviewFrame } from '@/lib/claude-code-preview/run-frame-bridge'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { PreviewToolCall, PreviewWaitKind } from '@/lib/claude-code-preview/decision-waiter'

export type AccessKind = 'screen' | 'apps' | 'terminal'

type CardCtx = Pick<PreviewToolContext, 'userId' | 'sessionId' | 'conversationOwnerUserId'>

export type AccessCardDeps = {
  publish: (ctx: CardCtx, frame: Record<string, unknown>) => Promise<void>
  register: (args: {
    userId: string
    sessionId: string
    waitId: string
    kind: PreviewWaitKind
    ref?: string
    toolCall?: PreviewToolCall
    approvalCard?: { toolName: string; chatClosable: boolean }
    timeoutMs?: number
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
}

/** What a command card offers, in the shape an agent's own permission request has. */
const COMMAND_OPTIONS = [
  { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
  { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
]

export const defaultAccessCardDeps: AccessCardDeps = {
  publish: (ctx, frame) => publishPreviewFrame(ctx, frame),
  register: (args) => registerPreviewWait(args),
  awaitDecision: (args) => awaitDecisionOnce(args),
  timeoutMs: OPENAB_PERMISSION_DECISION_TIMEOUT_MS,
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
  input: CardInput,
  deps: AccessCardDeps = defaultAccessCardDeps,
): Promise<boolean> {
  return (await askChatCardOutcome(ctx, input, deps)) === 'approved'
}

export type CardInput = {
  toolName: string
  line: string
  deviceId: string
  access: AccessKind | 'command'
  protectedCard?: boolean
}

/** How a card ended: a yes, an explicit deny, a cancel/supersede, or no answer before timeout. */
export type CardOutcome = 'approved' | 'rejected' | 'cancelled' | 'unanswered'

/** The same card, telling a no apart from no answer, so the agent can be told which. */
export async function askChatCardOutcome(
  ctx: CardCtx,
  input: CardInput,
  deps: AccessCardDeps = defaultAccessCardDeps,
): Promise<CardOutcome> {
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
  // A command asks as a tool approval, so the owner's Bot chat lists it and answers it too.
  const command = input.access === 'command'
  const kind = command ? 'agent-permission' : 'authorization-rule'

  await deps.register({
    userId: ctx.userId,
    sessionId: ctx.sessionId,
    waitId,
    kind,
    approvalCard: {
      toolName: input.protectedCard ? 'vault_get' : input.toolName,
      chatClosable: !input.protectedCard,
    },
    timeoutMs: deps.timeoutMs,
    ...(command
      ? { ref: waitId, toolCall: previewToolCall(input.line, { deviceId: input.deviceId }) }
      : {}),
  })
  await publish(
    command
      ? {
          type: 'tool-approval-request',
          toolCallId: waitId,
          approvalId: `openab:${waitId}`,
          source: 'openab',
          options: COMMAND_OPTIONS,
        }
      : { type: 'tool-approval-request', toolCallId: waitId, approvalId: waitId },
  )
  const outcome = await deps.awaitDecision({
    userId: ctx.userId,
    sessionId: ctx.sessionId,
    waitId,
    kind,
    timeoutMs: deps.timeoutMs,
  })
  const approved = outcome.status === 'decided' && outcome.decision.payload.decision === 'approved'
  const explicitReject =
    outcome.status === 'decided' &&
    outcome.decision.payload.decision !== 'approved' &&
    (outcome.decision.payload as { reason?: string }).reason === undefined

  await publish(
    approved
      ? { type: 'tool-output-available', toolCallId: waitId, output: { approved } }
      : {
          type: 'tool-output-error',
          toolCallId: waitId,
          errorText: outcome.status === 'unanswered' ? outcome.cardText : 'Not approved',
        },
  )

  if (approved) return 'approved'
  if (outcome.status === 'unanswered' && outcome.payload.timedOut === true) return 'unanswered'

  return explicitReject ? 'rejected' : 'cancelled'
}

/** The standing-access question: one card per access kind and computer. */
export function askAccessCard(
  args: AccessCardArgs,
  deps: AccessCardDeps = defaultAccessCardDeps,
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
