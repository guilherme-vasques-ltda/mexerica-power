// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getSessionBypass } from '@/lib/agent/auto-mode/store'
import { hasWaitingMessageFrom } from '@/lib/agent/pending-queue'
import { logEvent } from '@/lib/observability'
import { refuseExecution } from '@/mexerica/berga/permission'
import { nativeCuaApprovalSummary, shownCuaInput } from '@/mexerica/computer-use/native-cua'
import { rememberPermissionCard } from '@/mexerica/voice/relay/card-identity'

import {
  awaitPreviewDecision,
  previewToolCall,
  registerPreviewWait,
  supersedePendingAgentPermissions,
} from './decision-waiter'
import { approvalCardOf, logSupersededPermission } from './openab-permission-card'
import { askableInOwnerBotChat } from './owner-bot-chat'
import { nuphosToolName } from './preview-agent-update'
import { allowedUnattended, unattendedDeniedText, unattendedTurn } from './unattended-permission'

import type { PreviewDecision, PreviewToolCall, PreviewWait } from './decision-waiter'
import type {
  OpenAbPermissionOption,
  OpenAbPermissionOutcome,
  OpenAbPermissionRequest,
} from './openab-acp-session'
import type { wokenInOwnerBotChat } from './owner-bot-chat'
import type { PreviewAgentUpdate } from './preview-agent-update'
import type { KnownTool, UnattendedRun } from './unattended-permission'
import type { ReadPermissions } from '@/mexerica/berga/autonomy-read'

// Keep the human decision inside OpenAB's ACP prompt deadline.
export const OPENAB_PERMISSION_DECISION_TIMEOUT_MS = 2 * 60_000
export const PERMISSION_TIMED_OUT_TEXT =
  'Permission request timed out. Nothing ran. The person can still answer the card. Do not ask again in this turn.'
const PERMISSION_CANCELLED_TEXT = 'Permission request was cancelled'
const PERMISSION_SUPERSEDED_TEXT =
  'Not run: a new message cancelled the pending approval. Ask again if you still want it.'

type PermissionBridgeDeps = {
  refuseExecution?: typeof refuseExecution
  getSessionBypass: (conversationId: string, userId: string) => Promise<boolean>
  registerWait: (args: {
    userId: string
    sessionId: string
    waitId?: string
    kind: 'agent-permission'
    ref: string
    toolCall: PreviewToolCall
    approvalCard?: NonNullable<PreviewWait['approvalCard']>
    timeoutMs?: number
    nativeCuaSummary?: NonNullable<PreviewWait['nativeCuaSummary']>
  }) => Promise<PreviewWait>
  awaitDecision: (
    args: Parameters<typeof awaitPreviewDecision>[0] & { timeoutMs: number },
  ) => Promise<{ timedOut: true; reason?: string } | { timedOut: false; decision: PreviewDecision }>
  hasPendingMessages?: typeof hasWaitingMessageFrom
  supersedePermissions?: typeof supersedePendingAgentPermissions
  inOwnerBotChat?: typeof wokenInOwnerBotChat
}

const defaultDeps: PermissionBridgeDeps = {
  getSessionBypass,
  refuseExecution,
  registerWait: registerPreviewWait,
  awaitDecision: awaitPreviewDecision,
}

const cancelled = (): OpenAbPermissionOutcome => ({ outcome: { outcome: 'cancelled' } })

function optionById(
  options: OpenAbPermissionOption[],
  optionId: unknown,
): OpenAbPermissionOption | undefined {
  return typeof optionId === 'string'
    ? options.find((option) => option.optionId === optionId)
    : undefined
}

function allowOnce(options: OpenAbPermissionOption[]): OpenAbPermissionOption | undefined {
  return options.find((option) => option.kind === 'allow_once')
}

/** A reject lets the turn go on with the refusal; a cancel ends it. */
function deniedOutcome(
  options: OpenAbPermissionOption[],
  answer: 'cancel' | 'reject',
): OpenAbPermissionOutcome {
  const rejected =
    answer === 'reject' ? options.find((option) => option.kind === 'reject_once') : undefined

  return rejected ? { outcome: { outcome: 'selected', optionId: rejected.optionId } } : cancelled()
}

export async function handleOpenAbPermissionRequest(
  args: {
    userId: string
    conversationOwnerUserId?: string
    conversationId: string
    request: OpenAbPermissionRequest
    /** What the call itself already said: codex-acp asks about an MCP call by its id alone. */
    knownTool?: KnownTool
    reads?: ReadPermissions
    emit: (frame: Record<string, unknown>) => void
    handleTool: (update: Extract<PreviewAgentUpdate, { kind: 'tool' }>) => void
    /** Stops waiting when the turn is stopped; the agent is then answered with a cancel. */
    signal?: AbortSignal
    /** Called with the decision before the agent is answered, so the continuation lands on the decider's stream. */
    onDecision?: (decision: PreviewDecision) => void
    /** The turn's run: a headless one has nobody in the app to approve its requests. */
    run?: UnattendedRun
  },
  deps: PermissionBridgeDeps = defaultDeps,
): Promise<OpenAbPermissionOutcome> {
  const { request } = args
  const unattended = unattendedTurn(args.run)
  const toolCallId = request.toolCall.toolCallId

  if (!toolCallId || request.options.length === 0) {
    logEvent('warn', 'agent.openab_permission.cancelled', {
      reason: toolCallId ? 'no_options' : 'missing_tool_call_id',
      conversation_id: args.conversationId,
    })

    return cancelled()
  }
  const settleDenied = (
    errorText: string,
    answer: 'cancel' | 'reject' = 'cancel',
  ): OpenAbPermissionOutcome => {
    args.handleTool({
      kind: 'tool',
      toolCallId,
      title: request.toolCall.title,
      status: 'failed',
      contentText: errorText,
      revealed: true,
    })
    logEvent('info', 'agent.openab_permission.denied', {
      conversation_id: args.conversationId,
      tool_call_id: toolCallId,
      reason: errorText,
    })

    return deniedOutcome(request.options, answer)
  }

  // Mexerica: shown as failed, or a runtime that ends its turn on a refusal (Antigravity) spins.
  if (await deps.refuseExecution?.(args.conversationId, request.toolCall, args.knownTool))
    return settleDenied('Permission denied', 'reject')
  const bypass = await deps.getSessionBypass(
    args.conversationId,
    args.conversationOwnerUserId ?? args.userId,
  )

  const revealedTool = args.knownTool?.mcpToolName ?? nuphosToolName(request.toolCall.title)
  const rawInput = request.toolCall.rawInput ?? args.knownTool?.input
  const shownInput = shownCuaInput(revealedTool, request.toolCall.rawInput)
  const summary = revealedTool === 'local_cua' ? nativeCuaApprovalSummary(rawInput) : undefined

  args.handleTool({
    kind: 'tool',
    toolCallId,
    title: request.toolCall.title,
    status: 'pending',
    ...(bypass ? {} : { revealed: true }),
    ...(request.toolCall.rawInput === undefined ? {} : { rawInput: shownInput }),
  })

  const allow = (layer: string, reason: string): OpenAbPermissionOutcome => {
    const allowed = allowOnce(request.options)

    // Logged so a lost answer can be told apart from a request that never arrived.
    logEvent('info', 'agent.openab_permission.bypassed', {
      conversation_id: args.conversationId,
      tool_call_id: toolCallId,
      allowed: Boolean(allowed),
      layer,
    })

    args.emit({
      type: 'authorization-decision',
      toolCallId,
      decision: allowed ? 'allow' : 'deny',
      layer,
      reason: allowed ? reason : 'The agent did not offer an allow option.',
    })

    return allowed ? { outcome: { outcome: 'selected', optionId: allowed.optionId } } : cancelled()
  }

  if (bypass) return allow('bypass', 'Full Access is enabled for this conversation.')
  if (
    unattended.headless &&
    allowedUnattended(request.toolCall, unattended.wokenChannelIds, args.knownTool)
  )
    return allow('unattended', 'An automatic turn may read, and reply where it was called.')

  // Headless turns can only ask in the owner's Bot chat.
  if (unattended.failFast && !(await askableInOwnerBotChat(args, deps.inOwnerBotChat)))
    return settleDenied(unattendedDeniedText(request.toolCall.title), 'reject')

  const hasPendingMessages = deps.hasPendingMessages ?? hasWaitingMessageFrom
  const pending = () => hasPendingMessages(args.userId, args.conversationId, args.userId)
  const read = await args.reads?.(args, pending).catch(() => null)

  if (read && args.signal?.aborted) return cancelled()
  if (read?.allowed === true)
    return allow('berga_autonomy', 'The owner authorized this internal read.')
  const approvalCard = approvalCardOf(request.toolCall, args.knownTool, Boolean(read))
  const wait = await deps.registerWait({
    ...(read ? { waitId: read.waitId } : {}),
    userId: args.userId,
    sessionId: args.conversationId,
    kind: 'agent-permission',
    ref: toolCallId,
    toolCall: previewToolCall(request.toolCall.title, shownInput),
    ...(summary ? { nativeCuaSummary: summary } : {}),
    approvalCard,
    timeoutMs: OPENAB_PERMISSION_DECISION_TIMEOUT_MS,
  })

  rememberPermissionCard(wait.waitId, { ...request.toolCall, rawInput: shownInput })
  const conversationOwnerUserId = args.conversationOwnerUserId ?? args.userId
  const supersedePermissions = deps.supersedePermissions ?? supersedePendingAgentPermissions

  // Only the person whose turn this is supersedes it; an agent's message waits its turn.
  if (
    approvalCard.chatClosable &&
    (await hasPendingMessages(conversationOwnerUserId, args.conversationId, args.userId))
  ) {
    const superseded = await supersedePermissions({
      userId: args.userId,
      sessionId: args.conversationId,
      waitId: wait.waitId,
    })

    if (!deps.supersedePermissions) await awaitPreviewDecision({ ...wait, timeoutMs: 0 })

    logSupersededPermission(wait, conversationOwnerUserId, superseded)

    return settleDenied(PERMISSION_SUPERSEDED_TEXT)
  }

  args.emit({
    type: 'authorization-decision',
    toolCallId,
    decision: 'require_auth',
    layer: 'openab_acp',
  })
  args.emit({
    type: 'tool-approval-request',
    toolCallId,
    approvalId: `openab:${wait.waitId}`,
    source: 'openab',
    ...(summary ? { hasNativeCuaSummary: true } : {}),
    options: request.options,
  })

  const resolved = await deps.awaitDecision({
    userId: args.userId,
    sessionId: args.conversationId,
    waitId: wait.waitId,
    timeoutMs: OPENAB_PERMISSION_DECISION_TIMEOUT_MS,
    ...(args.signal ? { signal: args.signal } : {}),
  })

  if (resolved.timedOut || args.signal?.aborted) {
    // A headless turn nobody answered goes on and says it was not run.
    return resolved.timedOut && resolved.reason === 'timeout'
      ? settleDenied(PERMISSION_TIMED_OUT_TEXT, unattended.refusal)
      : settleDenied(PERMISSION_CANCELLED_TEXT)
  }
  args.onDecision?.(resolved.decision)
  const { payload } = resolved.decision

  if (read?.waitId === wait.waitId)
    await read
      .observe(payload, () => deps.getSessionBypass(args.conversationId, args.userId))
      .catch(() => null)
  if (read && args.signal?.aborted) return settleDenied(PERMISSION_CANCELLED_TEXT)
  if (payload.decision !== 'approved') {
    if (payload.reason === 'superseded_by_user_message')
      return settleDenied(PERMISSION_SUPERSEDED_TEXT)

    // A person's deny carries no reason; abandoned waits (runtime Stop, supersede,
    // OpenAB's own cancel) always do.
    return payload.reason === undefined
      ? settleDenied('Permission denied', unattended.refusal)
      : settleDenied(PERMISSION_CANCELLED_TEXT)
  }
  const selected =
    payload.selectedOptionId === undefined
      ? allowOnce(request.options)
      : optionById(request.options, payload.selectedOptionId)

  return selected
    ? { outcome: { outcome: 'selected', optionId: selected.optionId } }
    : settleDenied('Permission denied')
}
