// The chat approval card for standing computer access (MEP-393): the owner answers in the
// conversation, never on the Mac. No answer means no call. There is deliberately no
// Full Access path here: a switch or a real "yes" in the chat is the only way through.
import { randomUUID } from 'node:crypto'

import { registerPreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import { OPENAB_PERMISSION_DECISION_TIMEOUT_MS } from '@/lib/claude-code-preview/openab-permission-bridge'
import { awaitDecisionOnce } from '@/lib/claude-code-preview/preview-tools/decision-wait'
import { publishPreviewFrame } from '@/lib/claude-code-preview/run-frame-bridge'

import { skybergaChatSession } from '@/mexerica/skyberga/session-permission'

import { cardTitleFor } from './card-title'

import type { CardTitle } from './card-title'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { PreviewToolCall, PreviewWaitKind } from '@/lib/claude-code-preview/decision-waiter'
import type { PaymentDetails } from '../payment-card/details'

export type AccessKind = 'screen' | 'apps' | 'terminal'

type CardCtx = Pick<PreviewToolContext, 'userId' | 'sessionId' | 'conversationOwnerUserId'> & {
  turnHuman?: boolean
}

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
  skybergaChat?: typeof skybergaChatSession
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
  skybergaChat: skybergaChatSession,
}

const TITLES = {
  screen: 'seeScreen',
  apps: 'operateApps',
  terminal: 'terminal',
} as const satisfies Record<AccessKind, CardTitle>

export function notGrantedText(kind: string, toolLabel: string): string {
  return kind === 'terminal'
    ? `${toolLabel} was not approved for this computer, so nothing ran.`
    : `Computer access was not approved for ${toolLabel} on this computer, so nothing ran.`
}

export type AccessCardArgs = {
  ctx: CardCtx
  deviceId: string
  kind: AccessKind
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
  /** What the phones' card shows before it is opened: they read only `command` there. */
  phoneLine?: string
  /** What it pays, for the apps that draw it instead of the line. */
  payment?: PaymentDetails
}

/** How a card ended: a yes, a no (or a cancel), or no answer before the wait ran out. */
export type CardOutcome = 'approved' | 'rejected' | 'unanswered'

/** The same card, telling a no apart from no answer, so the agent can be told which. */
export async function askChatCardOutcome(
  ctx: CardCtx,
  input: CardInput,
  deps: AccessCardDeps = defaultAccessCardDeps,
): Promise<CardOutcome> {
  // Skyberga's own chat shows no card: what still needs a yes does not run there.
  if (await deps.skybergaChat?.(ctx.sessionId)) return 'rejected'
  // One wait per question: a reused id would resurrect the last answer for up to
  // six hours after the owner switched access off or stopped the turn.
  const waitId = `nuphos-${randomUUID()}`
  const publish = (frame: Record<string, unknown>) => deps.publish(ctx, frame).catch(() => {})
  const pays = input.payment ? { payment: input.payment } : {}

  await publish({
    type: 'tool-input-available',
    toolCallId: waitId,
    toolName: input.toolName,
    input: {
      title: input.line,
      deviceId: input.deviceId,
      access: input.access,
      ...(input.phoneLine ? { command: input.phoneLine } : {}),
      ...pays,
    },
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
    // The line is all there is to approve: with nothing beside it, a live call has to read it whole.
    toolCall: { title: input.line, ...pays },
    ...(command ? { ref: waitId } : {}),
  })
  await publish(
    command
      ? {
          type: 'tool-approval-request',
          toolCallId: waitId,
          approvalId: `openab:${waitId}`,
          source: 'openab',
          title: input.line,
          explainable: true,
          ...pays,
          options: COMMAND_OPTIONS,
        }
      : {
          type: 'tool-approval-request',
          toolCallId: waitId,
          approvalId: waitId,
          title: input.line,
          explainable: true,
        },
  )
  const outcome = await deps.awaitDecision({
    userId: ctx.userId,
    sessionId: ctx.sessionId,
    waitId,
    kind,
    timeoutMs: deps.timeoutMs,
  })
  const approved = outcome.status === 'decided' && outcome.decision.payload.decision === 'approved'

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

  return outcome.status === 'unanswered' && outcome.payload.timedOut === true
    ? 'unanswered'
    : 'rejected'
}

/** The standing-access question: one card per access kind and computer. */
export async function askAccessCard(
  args: AccessCardArgs,
  deps: AccessCardDeps = defaultAccessCardDeps,
): Promise<boolean> {
  const ownChat = await deps.skybergaChat?.(args.ctx.sessionId)

  // A command reaches this point only after its own approval; the rest needs the person's turn.
  if (ownChat)
    return ownChat === 'acts' && (args.kind === 'terminal' || args.ctx.turnHuman === true)

  return askChatCard(
    args.ctx,
    {
      toolName: args.kind === 'terminal' ? 'local_terminal' : 'local_cua',
      line: await cardTitleFor(args.ctx.userId, TITLES[args.kind], args.label),
      deviceId: args.deviceId,
      access: args.kind,
    },
    deps,
  )
}
