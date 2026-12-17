import { trackAgentProducer } from '@/lib/agent/producer-drain'

import { onceOnly } from './once-only'
import { classifyPermissionTool } from './write-doubt-classify'
import { guardMcpWriteDoubts } from './write-doubt-mcp'
import { logGuardError, resolveTeamAndDoubt } from './write-doubt-permission-resolve'
import {
  discardUnstartedStep,
  findMatchingDoubt,
  isDatabaseDisconnectedError,
  markWaitingApproval,
  recordOpenWriteStep,
  settleDoubt,
  settleMatchingDoubtsForTool,
} from './write-doubt-store'

import type { McpGuardDeps } from './write-doubt-mcp'
import type { PermissionGuardDeps, PermissionGuardInput } from './write-doubt-permission-resolve'
import type { WriteStepInput } from './write-doubt-store'
import type { WriteDoubtSettlement, WriteDoubtSummary } from './write-doubt-types'
import type { PreviewDecision } from '@/lib/claude-code-preview/decision-waiter'
import type {
  OpenAbPermissionOutcome,
  OpenAbPermissionRequest,
} from '@/lib/claude-code-preview/openab-acp-session'
import type { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'

export { guardMcpWriteDoubts }
export type { McpGuardDeps, PermissionGuardDeps, PermissionGuardInput }

function isRejectOption(options: OpenAbPermissionRequest['options'], optionId: string): boolean {
  const match = options.find((option) => option.optionId === optionId)

  return Boolean(match && (match.kind === 'reject_once' || match.kind === 'reject_always'))
}

export async function hasActiveWriteDoubtForTool(
  teamId: string,
  sessionId: string,
  toolName: string,
  findDoubt: (t: string, s: string, tool: string) => Promise<WriteDoubtSummary | null> = (
    t,
    s,
    tool,
  ) => findMatchingDoubt(t, s, tool),
): Promise<boolean> {
  if (!teamId || !sessionId) return false
  try {
    return Boolean(await findDoubt(teamId, sessionId, toolName))
  } catch (err) {
    logGuardError('lookup_failed', err, sessionId)

    return !isDatabaseDisconnectedError(err)
  }
}

export async function settleWriteDoubtsForSecondaryApproval(
  teamId: string,
  sessionId: string,
  toolName: string,
  settlement: WriteDoubtSettlement,
  actorUserId?: string,
): Promise<void> {
  if (!teamId || !sessionId) return
  await settleMatchingDoubtsForTool(teamId, sessionId, toolName, settlement, actorUserId).catch(
    (err: unknown) => logGuardError('secondary_settle_failed', err, sessionId),
  )
}

type PermissionFlowState = {
  cardShown: boolean
  humanApproved: boolean
  humanRejected: boolean
  autoAllowed: boolean
  actorUserId?: string
}

async function finalizePermissionOutcome(args: {
  input: PermissionGuardInput
  classified: ReturnType<typeof classifyPermissionTool>
  teamId?: string
  doubt: WriteDoubtSummary | null
  stepInput?: WriteStepInput
  state: PermissionFlowState
  approved: boolean
  deps: PermissionGuardDeps
}): Promise<void> {
  const { input, classified, teamId, doubt, stepInput, state, approved, deps } = args
  const settle =
    deps.settleDoubt ??
    ((t: string, s: string, id: string, st: WriteDoubtSettlement, u?: string) =>
      settleDoubt(t, s, id, st, u))

  if (approved) {
    if (doubt?.id && teamId) {
      await settle(
        teamId,
        input.conversationId,
        doubt.id,
        'redone_by_user',
        state.actorUserId,
      ).catch((err: unknown) => {
        logGuardError('settle_failed', err, input.conversationId)
      })
    }
    if (!classified.isReadOnly && stepInput) {
      const recordOpen = deps.recordOpen ?? ((item, opts) => recordOpenWriteStep(item, opts))

      await recordOpen(stepInput, { fromApproval: true }).catch((err: unknown) => {
        logGuardError('open_after_approval_failed', err, input.conversationId)
      })
    }

    return
  }
  if (state.cardShown && !classified.isReadOnly && teamId) {
    const discard = deps.discardUnstarted ?? ((t, s, id) => discardUnstartedStep(t, s, id))

    await discard(teamId, input.conversationId, input.request.toolCall.toolCallId).catch(
      (err: unknown) => {
        logGuardError('discard_failed', err, input.conversationId)
      },
    )
  }
  if (doubt?.id && teamId && state.humanRejected) {
    await settle(
      teamId,
      input.conversationId,
      doubt.id,
      'rejected_by_user',
      state.actorUserId,
    ).catch((err: unknown) => {
      logGuardError('reject_settle_failed', err, input.conversationId)
    })
  }
}

export async function guardPermissionAgainstWriteDoubt(
  input: PermissionGuardInput,
  handleRequest: (
    nextInput: Parameters<typeof handleOpenAbPermissionRequest>[0],
    override?: { getSessionBypass: () => Promise<boolean> },
  ) => Promise<OpenAbPermissionOutcome>,
  deps: PermissionGuardDeps = {},
): Promise<OpenAbPermissionOutcome> {
  const classified = classifyPermissionTool(input.request.toolCall, input.knownTool)
  const { teamId, doubt } = await resolveTeamAndDoubt(input, classified, deps)
  const stepInput: WriteStepInput | undefined = teamId
    ? {
        teamId,
        sessionId: input.conversationId,
        toolCallId: input.request.toolCall.toolCallId,
        turnKey: input.turnKey ?? 'permission',
        canonicalTool: classified.canonicalTool,
        displayName: classified.displayName,
        ...(classified.toolKind ? { toolKind: classified.toolKind } : {}),
        inputHash: classified.inputHash,
        argSummary: classified.argSummary,
      }
    : undefined
  const state: PermissionFlowState = {
    cardShown: false,
    humanApproved: false,
    humanRejected: false,
    autoAllowed: false,
  }

  const emit = (frame: Record<string, unknown>) => {
    if (frame.type === 'tool-approval-request') {
      state.cardShown = true
      if (!classified.isReadOnly && stepInput) {
        const markWaiting = deps.markWaiting ?? ((item) => markWaitingApproval(item))

        void trackAgentProducer(() =>
          markWaiting(stepInput).catch((err: unknown) => {
            logGuardError('waiting_mark_failed', err, input.conversationId)
          }),
        )
      }
    }
    if (frame.type === 'authorization-decision' && frame.decision === 'allow')
      state.autoAllowed = true
    if (doubt && frame.type === 'authorization-decision' && frame.decision === 'require_auth') {
      input.emit({
        ...frame,
        reason: 'interrupted_write_doubt',
        ...(doubt.id ? { doubtId: doubt.id } : {}),
        doubtReason: doubt.doubtReason,
        readVerified: Boolean(doubt.readVerifiedInTurnKey),
      })

      return
    }
    input.emit(frame)
  }

  const onDecision = (decision: PreviewDecision) => {
    const payload = decision.payload as { decision?: string; reason?: string; actorUserId?: string }

    state.actorUserId = payload.actorUserId ?? input.userId
    if (payload.decision === 'approved') state.humanApproved = true
    else if (payload.reason === undefined) state.humanRejected = true
    input.onDecision?.(decision)
  }

  const { reads: _reads, run: _run, ...attended } = input
  const guardedInput: Parameters<typeof handleOpenAbPermissionRequest>[0] = doubt
    ? {
        ...attended,
        request: { ...input.request, options: onceOnly(input.request.options) },
        emit,
        onDecision,
      }
    : { ...input, emit, onDecision }

  const outcome = await handleRequest(
    guardedInput,
    doubt ? { getSessionBypass: () => Promise.resolve(false) } : undefined,
  )
  const approved =
    outcome.outcome.outcome === 'selected' &&
    !isRejectOption(guardedInput.request.options, outcome.outcome.optionId) &&
    (state.humanApproved || state.autoAllowed)

  await finalizePermissionOutcome({
    input,
    classified,
    teamId,
    doubt,
    stepInput,
    state,
    approved,
    deps,
  })

  return outcome
}
