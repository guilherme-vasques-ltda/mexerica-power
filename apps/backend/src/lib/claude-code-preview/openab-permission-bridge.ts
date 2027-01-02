// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- upstream permission bridge with the private topic relay hook */
import { getSessionBypass } from '@/lib/agent/auto-mode/store'
import { hasWaitingMessageFrom } from '@/lib/agent/pending-queue'
import { isHandedOff } from '@/lib/lifecycle'
import { requiresOwnerApprovalInMeeting } from '@/lib/meetings/restricted-profile'
import { logEvent } from '@/lib/observability'
import { renameAsks } from '@/mexerica/act-alone/rename'
import { isBergaSession } from '@/mexerica/berga/marker'
import { refuseExecution } from '@/mexerica/berga/permission'
import { readsOwnPackage } from '@/mexerica/bot-packages/own-read'
import { PLAN_FIRST_REFUSAL, refusePlanExecution } from '@/mexerica/plan-first/lock'
import { ANSWER_TOPIC_QUESTION_TOOL } from '@/mexerica/bot-topics/relay-types'
import { chromeCopy } from '@/mexerica/chrome-extension/model-refusal'
import { answerWebCall, keepPagesAnswer } from '@/mexerica/chrome-extension/web-lock'
import { inDelegatedTask } from '@/mexerica/command-guard/delegated'
import * as commandGuard from '@/mexerica/command-guard/guard'
import { ownFolderText, refuseUnheld } from '@/mexerica/computer-access/own-folder'
import {
  refuseSharedTerminal,
  sharedTerminalText,
} from '@/mexerica/computer-access/shared-terminal'
import { tellTerminalClosed } from '@/mexerica/computer-access/shared-terminal-notice'
import { nativeCuaApprovalSummary, shownCuaInput } from '@/mexerica/computer-use/native-cua'
import { callMark, spendKeptYes } from '@/mexerica/decision-cards/kept-yes'
import { resumedApprovalWait } from '@/mexerica/decision-cards/resumed-wait'
import { answeredOption, permissionCall } from '@/mexerica/dispatched-tool/permission-name'
import {
  refusedChannel,
  refusedChannelText,
  refusedWork,
  refusedWorkText,
} from '@/mexerica/dispatched-tool/refused-channel'
import { runsUnasked } from '@/mexerica/dispatched-tool/unasked'
import { withFileChanges } from '@/mexerica/file-approval/request'
import { permissionToolRisk } from '@/mexerica/outside-signals/permission-risk'
import { askedPayment } from '@/mexerica/payment-card/asked'
import { askedAlready } from '@/mexerica/payment-card/repeated'
import { accountLanguage } from '@/mexerica/push-copy'
import { refuseReservedExecution } from '@/mexerica/reserved-bots/tools'
import {
  NOT_IN_SKYBERGA,
  USE_SKYBERGA,
  runsInSkybergaChat,
  skybergaChatSession,
} from '@/mexerica/skyberga/session-permission'
import { PAUSED_BY_PERSON } from '@/mexerica/skyberga/session-status'
import { onlyAsksForWork } from '@/mexerica/skyberga/steps-tool'

import {
  awaitPreviewDecision,
  previewToolCall,
  registerPreviewWait,
  supersedePendingAgentPermissions,
} from './decision-waiter'
import { onceSent } from './openab-acp-permission'
import { approvalCardOf, logSupersededPermission } from './openab-permission-card'
import { askableInOwnerBotChat } from './owner-bot-chat'
import { DISPATCH_TOOL } from './preview-tools/antigravity-dispatcher'
import {
  allowOnce,
  allowedUnattended,
  alwaysAskDeniedText,
  approvalOptionsForTool,
  deniedOutcome,
  isAlwaysAskTool,
  unattendedDeniedText,
  unattendedTurn,
} from './unattended-permission'

import type { PreviewDecision, PreviewToolCall, PreviewWait } from './decision-waiter'
import type { OpenAbPermissionOutcome, OpenAbPermissionRequest } from './openab-acp-session'
import type { wokenInOwnerBotChat } from './owner-bot-chat'
import type { PreviewAgentUpdate } from './preview-agent-update'
import type { KnownTool, UnattendedRun } from './unattended-permission'
import type { RunPermissions } from '@/mexerica/automation-permissions/decide'
import type { ReadPermissions } from '@/mexerica/berga/autonomy-read'
import type { AskedCall, SkybergaAnswer } from '@/mexerica/skyberga/session-permission'

const REPORT_TOOL = 'report_task'

// Keep the human decision inside OpenAB's ACP prompt deadline.
export const OPENAB_PERMISSION_DECISION_TIMEOUT_MS = 2 * 60_000
export const PERMISSION_TIMED_OUT_TEXT =
  'Permission request timed out. Nothing ran. The person can still answer the card. Do not ask again in this turn.'
const PERMISSION_CANCELLED_TEXT = 'Permission request was cancelled'
const PERMISSION_SUPERSEDED_TEXT =
  'Not run: a new message cancelled the pending approval. Ask again if you still want it.'

type PermissionBridgeDeps = {
  refuseExecution?: typeof refuseExecution
  refuseReserved?: typeof refuseReservedExecution
  refusePlan?: typeof refusePlanExecution
  refuseTerminal?: typeof refuseSharedTerminal
  refuseUnheld?: typeof refuseUnheld
  tellTerminalClosed?: typeof tellTerminalClosed
  answerWebCall?: typeof answerWebCall
  keepPagesAnswer?: typeof keepPagesAnswer
  renameAsks?: typeof renameAsks
  getSessionBypass: (conversationId: string, userId: string) => Promise<boolean>
  registerWait: (args: {
    userId: string
    sessionId: string
    waitId?: string
    kind: 'agent-permission'
    ref: string
    toolCall: PreviewToolCall
    approvalCard?: NonNullable<PreviewWait['approvalCard']>
    call?: string
    timeoutMs?: number
    nativeCuaSummary?: NonNullable<PreviewWait['nativeCuaSummary']>
  }) => Promise<PreviewWait>
  /** Mexerica: the yes to this same call, given after its connection dropped. */
  keptYes?: { mark: typeof callMark; spend: typeof spendKeptYes }
  resumeWait?: typeof resumedApprovalWait
  awaitDecision: (
    args: Parameters<typeof awaitPreviewDecision>[0] & { timeoutMs: number },
  ) => Promise<
    | { timedOut: true; reason?: string }
    | { timedOut: false; decision: PreviewDecision; sent?: () => void }
  >
  hasPendingMessages?: typeof hasWaitingMessageFrom
  supersedePermissions?: typeof supersedePendingAgentPermissions
  inOwnerBotChat?: typeof wokenInOwnerBotChat
  delegated?: typeof inDelegatedTask
  skybergaChat?: typeof skybergaChatSession
  /** Mexerica: whether this conversation may report to the chat that gave it the work, unasked. */
  mayReportAlone?: (userId: string, conversationId: string) => Promise<boolean>
}

/** What every chat uses. A list of its own elsewhere would miss the next rule added here. */
export const bridgeDeps: PermissionBridgeDeps = {
  getSessionBypass,
  answerWebCall,
  keepPagesAnswer,
  refuseExecution,
  refuseTerminal: refuseSharedTerminal,
  refuseUnheld,
  tellTerminalClosed,
  renameAsks,
  registerWait: registerPreviewWait,
  keptYes: { mark: callMark, spend: spendKeptYes },
  awaitDecision: awaitPreviewDecision,
  delegated: inDelegatedTask,
  mayReportAlone: async (userId, conversationId) =>
    (await import('@/mexerica/act-alone/report')).mayReportAlone(userId, conversationId),
}

/** Whether the person asked to decide this call, or one open beside it that the id may stand for. */
async function anyAsksFirst(
  args: Pick<
    Parameters<typeof handleOpenAbPermissionRequest>[0],
    'conversationId' | 'conversationOwnerUserId' | 'userId' | 'otherCalls'
  >,
  call: { name: string | null; input: unknown },
  asks: PermissionBridgeDeps['renameAsks'],
) {
  if (!asks) return false
  const others = (args.otherCalls ?? []).map((each) => ({
    name: each.mcpToolName ?? null,
    input: each.input,
  }))

  for (const { name, input } of [call, ...others])
    if (
      await asks(
        args.conversationId,
        args.conversationOwnerUserId ?? args.userId,
        name,
        input,
      ).catch(() => true)
    )
      return true

  return false
}

/** codex-acp names the server only by the question's id when an MCP server itself asks. */
function elicitedBy({ toolCallId, rawInput }: OpenAbPermissionRequest['toolCall']) {
  const server = (rawInput as { serverName?: unknown } | null | undefined)?.serverName

  return typeof server === 'string' && toolCallId === `elicitation-${server}` ? server : undefined
}

const cancelled = (): OpenAbPermissionOutcome => ({ outcome: { outcome: 'cancelled' } })

export async function handleOpenAbPermissionRequest(
  args: {
    userId: string
    conversationOwnerUserId?: string
    conversationId: string
    request: OpenAbPermissionRequest
    /** What the call itself already said: codex-acp asks about an MCP call by its id alone. */
    knownTool?: KnownTool
    /** Mexerica: the agent that asks. */
    provider?: string
    /** Mexerica: calls the request may really be about, when codex-acp asks with another one open. */
    otherCalls?: KnownTool[]
    reads?: ReadPermissions
    /** Mexerica (MEP-1790): the automation this turn runs, and what its owner lets it do alone. */
    automation?: RunPermissions
    emit: (frame: Record<string, unknown>) => void
    handleTool: (update: Extract<PreviewAgentUpdate, { kind: 'tool' }>) => void
    /** Stops waiting when the turn is stopped; the agent is then answered with a cancel. */
    signal?: AbortSignal
    /** Called with the decision before the agent is answered, so the continuation lands on the decider's stream. */
    onDecision?: (decision: PreviewDecision) => void
    /** Runs before anything is asked: the turn's own send leaves the queue, so it cannot supersede its approval. */
    beforeAsk?: () => Promise<unknown>
    /** Mexerica: what the Skyberga session open in this conversation answers for the call. */
    skyberga?: (call: AskedCall) => Promise<SkybergaAnswer | null>
    /** Mexerica: the turn read another service's data, so nothing native runs without the person. */
    afterRead?: boolean
    /** The turn came from a server that let go of it, so this call may have an open card already. */
    handedOff?: boolean
    /** The turn's run: a headless one has nobody in the app to approve its requests. */
    run?: UnattendedRun
  },
  deps: PermissionBridgeDeps = bridgeDeps,
): Promise<OpenAbPermissionOutcome> {
  const request = withFileChanges(args.request, args.knownTool)
  const unattended = unattendedTurn(args.run)

  const stopped = () => {
    // Any answer here would refuse the call; unanswered, the runtime asks the next server.
    if (isHandedOff(args.signal)) throw args.signal?.reason

    return cancelled()
  }

  await args.beforeAsk?.()
  if (args.signal?.aborted) return stopped()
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
    needsFullAccess = false,
    /** What the server's log keeps, when the text shown names something private. */
    logged = errorText,
  ): OpenAbPermissionOutcome => {
    args.handleTool({
      kind: 'tool',
      toolCallId,
      title: request.toolCall.title,
      status: 'failed',
      contentText: errorText,
      revealed: true,
      ...(needsFullAccess ? { needsFullAccess } : {}),
    })
    logEvent('info', 'agent.openab_permission.denied', {
      conversation_id: args.conversationId,
      tool_call_id: toolCallId,
      reason: logged,
    })

    return deniedOutcome(request.options, answer)
  }

  // Mexerica: a search or page of another company, in a conversation with content that may not go there.
  const web = await deps.answerWebCall?.(args.conversationId, request.toolCall)

  if (web && web !== 'allow')
    return settleDenied(chromeCopy(web, await accountLanguage(args.userId)), 'reject')
  // Mexerica: shown as failed, or a runtime that ends its turn on a refusal (Antigravity) spins.
  if (await deps.refuseExecution?.(args.conversationId, request.toolCall, args.knownTool))
    return settleDenied('Permission denied', 'reject')
  if (
    await (deps.refuseReserved ?? refuseReservedExecution)(
      args.conversationId,
      request.toolCall,
      args.knownTool,
    )
  )
    return settleDenied('Permission denied', 'reject')
  if (
    await (deps.refusePlan ?? refusePlanExecution)(
      args.conversationId,
      request.toolCall,
      args.knownTool,
    )
  )
    return settleDenied(PLAN_FIRST_REFUSAL, 'reject')
  const webOnce = web === 'allow' && !args.afterRead ? allowOnce(request.options) : undefined

  if (webOnce) return { outcome: { outcome: 'selected', optionId: webOnce.optionId } }
  const bypass = await deps.getSessionBypass(
    args.conversationId,
    args.conversationOwnerUserId ?? args.userId,
  )

  const call = permissionCall(request.toolCall, args.knownTool)
  const revealedTool = call.name

  if (await deps.refuseTerminal?.(args.conversationId, call, request.toolCall)) {
    const closed = sharedTerminalText(await accountLanguage(args.userId))

    await deps.tellTerminalClosed?.(args.conversationId, unattended.wokenChannelIds, closed)

    return settleDenied(closed, 'reject')
  }
  if (revealedTool === null && (await deps.refuseUnheld?.(args.conversationId)))
    return settleDenied(ownFolderText(await accountLanguage(args.userId)), 'reject')
  const guard = commandGuard.guardToolCall(revealedTool, call.input, request.toolCall)

  commandGuard.recordGuardBlock(guard, 'permission_bridge')
  // Work another conversation delegated sends nothing out on its own; unknown counts as delegated.
  const outward =
    guard.outward &&
    unattended.headless &&
    ((await deps.delegated?.(args.conversationId).catch(() => true)) ?? false)
      ? guard.outward
      : undefined
  const guarded = guard.catastrophic || guard.risk === 'reflect' || outward !== undefined
  const mustAsk =
    guarded ||
    isAlwaysAskTool(revealedTool) ||
    (await anyAsksFirst(args, call, deps.renameAsks)) ||
    (await requiresOwnerApprovalInMeeting(args.conversationId, revealedTool))
  const effectiveBypass = bypass && !mustAsk
  const asked: AskedCall = {
    name: revealedTool,
    // As the agent sent it: a file's name in the title is no tool.
    id: args.knownTool?.mcpToolId ?? args.request.toolCall.title,
    server: elicitedBy(request.toolCall),
    input: call.input,
  }
  const answered =
    mustAsk || effectiveBypass || unattended.headless ? null : await args.skyberga?.(asked)
  const ownChat =
    answered || effectiveBypass
      ? null
      : await (deps.skybergaChat ?? skybergaChatSession)(args.conversationId)
  // `args.skyberga` is there only when the person wrote this turn.
  const runsThere =
    !mustAsk &&
    !unattended.headless &&
    !args.afterRead &&
    args.skyberga !== undefined &&
    runsInSkybergaChat(ownChat, asked)
  const skyberga = runsThere ? 'allow' : answered

  if (skyberga === 'use_skyberga') return settleDenied(USE_SKYBERGA, 'reject')
  // Skyberga's own chat also knows its computer when more than one is connected.
  const newList = revealedTool === 'skyberga_steps' && !onlyAsksForWork(call.input)

  if (skyberga === 'paused' || (ownChat?.startsWith('paused') && newList))
    return settleDenied(PAUSED_BY_PERSON, 'reject')
  const { changes } = request.toolCall
  const shownInput = changes ? { changes } : shownCuaInput(revealedTool, guard.input)
  const summary = revealedTool === 'local_cua' ? nativeCuaApprovalSummary(guard.input) : undefined
  const shownOptions = approvalOptionsForTool(request.options, mustAsk || call.dispatched)
  const ownPackage = !mustAsk && readsOwnPackage(call, args.request, args.otherCalls)
  // Berga reached its tools through the dispatcher before any other Agent on Pi did, and always asked.
  const unasked =
    !mustAsk &&
    runsUnasked(call, args.provider, unattended.headless) &&
    (call.name === DISPATCH_TOOL || !(await isBergaSession(args.conversationId)))

  const refusal = guard.refusal ?? outward?.advice

  if (guarded && (refusal || !allowOnce(request.options)))
    return settleDenied(refusal ?? commandGuard.GUARD_REFUSAL, 'reject')
  if (ownChat && !runsThere) return settleDenied(NOT_IN_SKYBERGA, 'reject')

  args.handleTool({
    kind: 'tool',
    toolCallId,
    title: request.toolCall.title,
    status: 'pending',
    ...(effectiveBypass || skyberga === 'allow' || ownPackage || unasked ? {} : { revealed: true }),
    ...(request.toolCall.rawInput === undefined && !changes ? {} : { rawInput: shownInput }),
  })

  const allow = (layer: string, reason: string): OpenAbPermissionOutcome => {
    const allowed = allowOnce(request.options)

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

  if (effectiveBypass) return allow('bypass', 'Full Access is enabled for this conversation.')
  if (skyberga === 'allow')
    return allow('skyberga_session', 'The person opened Skyberga in this conversation.')
  if (ownPackage) return allow('own_package', 'The Bot only read its own package.')
  if (
    !mustAsk &&
    unattended.headless &&
    args.run?.trace?.route === 'agent.thread' &&
    revealedTool === ANSWER_TOPIC_QUESTION_TOOL
  )
    return allow(
      'bot_topic_relay',
      'The server only delivers a short answer to its original private topic.',
    )
  if (
    !mustAsk &&
    unattended.headless &&
    allowedUnattended(request.toolCall, unattended.wokenChannelIds, args.knownTool)
  )
    return allow('unattended', 'An automatic turn may read, and reply where it was called.')
  if (unasked) return allow('dispatcher', 'The agent runs this without asking.')
  if (
    !mustAsk &&
    unattended.headless &&
    revealedTool === REPORT_TOOL &&
    !args.otherCalls?.length &&
    (await deps.mayReportAlone?.(args.userId, args.conversationId).catch(() => false))
  )
    return allow('report_origin', 'An automatic turn may report to the chat that gave it the work.')

  const alone =
    !mustAsk && revealedTool === null && unattended.headless
      ? await args.automation?.decide(request.toolCall)
      : undefined

  if (alone === true) return allow('automation', 'The owner allowed this in the automation.')

  // Mexerica: a call named by its id alone, or one whose summary the person must read, asks again.
  const mark =
    summary || args.otherCalls?.length
      ? undefined
      : await deps.keptYes?.mark(args.conversationId, args.request.toolCall)
  const once = mark && allowOnce(shownOptions)
  const spent =
    once &&
    (await deps.keptYes?.spend({
      userId: args.userId,
      ownerUserId: args.conversationOwnerUserId ?? args.userId,
      sessionId: args.conversationId,
      toolCallId,
      call: mark,
    }))

  if (once && spent) {
    logEvent('info', 'agent.openab_permission.kept_yes', {
      conversation_id: args.conversationId,
      tool_call_id: toolCallId,
    })

    return onceSent({ outcome: { outcome: 'selected', optionId: once.optionId } }, spent)
  }

  // Mexerica: Full Access is all it takes, so the person is told, in the chat and in the automation.
  const otherChannel = mustAsk ? undefined : refusedChannel(revealedTool)
  const ownWork =
    mustAsk || revealedTool !== null || guard.risk || guard.catastrophic
      ? undefined
      : refusedWork(request.toolCall.kind, args.provider)
  const leftOut = (unanswered: boolean) =>
    void args.automation?.leftOut(request.toolCall, {
      alwaysAsks: mustAsk || revealedTool !== null,
      unanswered,
      otherChannel,
      ownWork,
    })

  // Headless turns can only ask in the owner's Bot chat, or in a rehearsal the owner watches.
  if (
    unattended.failFast &&
    !args.automation?.rehearsal &&
    !(await askableInOwnerBotChat(args, deps.inOwnerBotChat))
  ) {
    leftOut(false)
    if (otherChannel || ownWork) {
      const language = await accountLanguage(args.userId)

      return settleDenied(
        otherChannel
          ? refusedChannelText(otherChannel, language)
          : refusedWorkText(ownWork!, language),
        'reject',
        true,
      )
    }

    const refusal = commandGuard.unanswered(guard, () =>
      mustAsk
        ? alwaysAskDeniedText(call.shown.title)
        : (alone ?? unattendedDeniedText(call.shown.title)),
    )

    // An automation's refusal says where a file really is, which is not for the server's log.
    return settleDenied(
      refusal,
      'reject',
      false,
      refusal === alone ? 'automation_not_allowed' : refusal,
    )
  }

  const hasPendingMessages = deps.hasPendingMessages ?? hasWaitingMessageFrom
  const pending = () => hasPendingMessages(args.userId, args.conversationId, args.userId)
  const read = mustAsk ? null : await args.reads?.(args, pending).catch(() => null)

  if (read && args.signal?.aborted) return stopped()
  if (read?.allowed === true)
    return allow('berga_autonomy', 'The owner authorized this internal read.')
  const approvalCard = approvalCardOf(call.shown, call.known, Boolean(read))
  const risk = permissionToolRisk(
    { sessionId: args.conversationId, userId: args.userId },
    request.toolCall,
    args.knownTool,
  )
  const offer =
    mustAsk || revealedTool !== null ? undefined : args.automation?.offer(request.toolCall)
  const cardTitle = request.cardTitle ?? call.shown.title
  const { payment, mark: paymentMark } = askedPayment(args.conversationId, cardTitle, call.shown)
  const who = {
    userId: args.conversationOwnerUserId ?? args.userId,
    sessionId: args.conversationId,
  }
  const repeated = payment && paymentMark && (await askedAlready(who, paymentMark, toolCallId))
  const pays = payment
    ? { payment: { ...payment, ...(repeated && { notice: 'repeated' as const }) } }
    : {}
  const asking = {
    userId: args.userId,
    sessionId: args.conversationId,
    kind: 'agent-permission' as const,
    ref: toolCallId,
    toolCall: {
      ...previewToolCall(cardTitle, shownInput),
      ...risk,
      ...pays,
      ...read?.shown,
      ...(offer ? { automation: offer } : {}),
    },
    ...(summary ? { nativeCuaSummary: summary } : {}),
    approvalCard: { ...approvalCard, ...(paymentMark ? { payment: paymentMark } : {}) },
    ...(mark && !read ? { call: mark } : {}),
  }
  const wait =
    (args.handedOff && !read ? await (deps.resumeWait ?? resumedApprovalWait)(asking) : null) ??
    (await deps.registerWait({
      ...asking,
      ...(read ? { waitId: read.waitId } : {}),
      timeoutMs: OPENAB_PERMISSION_DECISION_TIMEOUT_MS,
    }))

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
    // The step is named by the Bot's own words; the card says the tool itself.
    title: cardTitle,
    source: 'openab',
    explainable: true,
    ...(summary ? { hasNativeCuaSummary: true } : {}),
    ...risk,
    ...pays,
    ...(offer ? { automation: offer } : {}),
    options: shownOptions,
  })

  const resolved = await deps.awaitDecision({
    userId: args.userId,
    sessionId: args.conversationId,
    waitId: wait.waitId,
    timeoutMs: OPENAB_PERMISSION_DECISION_TIMEOUT_MS,
    ...(args.signal ? { signal: args.signal } : {}),
  })

  if (resolved.timedOut && isHandedOff(args.signal)) return stopped()
  // An answer the runtime already gave up for this waiter is delivered, handoff or not.
  if (resolved.timedOut || (args.signal?.aborted && !isHandedOff(args.signal))) {
    if (!resolved.timedOut || resolved.reason !== 'timeout')
      return settleDenied(PERMISSION_CANCELLED_TEXT)
    leftOut(true)

    // A headless turn nobody answered goes on and says it was not run.
    return settleDenied(PERMISSION_TIMED_OUT_TEXT, unattended.refusal)
  }
  args.onDecision?.(resolved.decision)
  const { sent } = resolved
  const { payload } = resolved.decision

  if (read?.waitId === wait.waitId)
    await read
      .observe(payload, () => deps.getSessionBypass(args.conversationId, args.userId))
      .catch(() => null)
  if (read && args.signal?.aborted && !isHandedOff(args.signal))
    return onceSent(settleDenied(PERMISSION_CANCELLED_TEXT), sent)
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
      ? allowOnce(shownOptions)
      : answeredOption(request.options, shownOptions, payload.selectedOptionId, call.dispatched)

  if (!selected) return onceSent(settleDenied('Permission denied'), sent)
  const kept = await deps.keepPagesAnswer?.(
    args.conversationId,
    request.toolCall,
    request.options,
    selected,
  )

  return onceSent({ outcome: { outcome: 'selected', optionId: (kept ?? selected).optionId } }, sent)
}
