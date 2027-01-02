import {
  CROP_TTL_MS,
  isAction,
  isApprovalChallenge,
  isMode,
  isExecutionMode,
  allowsActionVia,
  isOverlayTarget,
  isPointingSelection,
} from './actions.ts'
import { consistentEvidence, evidenceFields } from './evidence.ts'
import {
  bool,
  counter,
  id,
  literal,
  record,
  refine,
  scope,
  union,
  type Infer,
  type Shape,
  type Guard,
} from './schema.ts'
import {
  isPointPins,
  isPointRegion,
  isPointReply,
  isPointReplyCommand,
  pointPasteBlocker,
  type PointPasteBlockedReason,
} from './point.ts'
export const isGuardEvent = record({
  ...scope,
  type: literal('takeover', 'escape', 'secureInput', 'tapLost'),
  timestamp: counter,
  source: literal('eventTap', 'secureInput', 'watchdog'),
})
export type GuardEvent = Infer<typeof isGuardEvent>

const respondApproval = record({
  ...scope,
  type: literal('respondApproval'),
  ticketId: id,
  decision: literal('approve', 'deny'),
})
export type ApprovalResponse = Infer<typeof respondApproval>
// IPC v2. The renderer never chooses a grant, driver tool, API key, hashes or AX token.
export const SKYBERGA_IPC = Object.freeze({
  getSnapshot: 'skyberga:v2:getSnapshot',
  command: 'skyberga:v2:command',
  snapshot: 'skyberga:v2:snapshot',
} as const)
export type PointPasteCheck =
  | { allowed: true }
  | {
      allowed: false
      reason: PointPasteBlockedReason | 'invalid_command' | 'stale_generation' | 'stale_reply'
    }

// Share the state machine and IPC checks, keeping each version's provider vocabulary closed.
export function createSessionGuards<
  S extends string,
  C extends { source: string },
  E extends string,
>(
  isJevSource: Guard<S>,
  isDecisionConfig: Guard<C>,
  isErrorCode: Guard<E>,
  matchesSource: (source: S, error: E) => boolean,
) {
  const isSessionCommand = union(
    record({ type: literal('start'), conversationId: id }),
    record({ ...scope, type: literal('stop', 'pause', 'resume', 'beginPointing', 'endPointing') }),
    record({ ...scope, type: literal('setMode'), mode: isMode }),
    respondApproval,
    refine(
      record(
        { ...scope, type: literal('confirmPointingCrop'), selectionId: id, confirmed: bool },
        { cropOnly: literal(true) },
      ),
      (command) => command.confirmed || !command.cropOnly,
    ),
    record({ ...scope, type: literal('configureDecision'), source: isJevSource, consent: bool }),
  )

  const empty = literal(null)
  const common = {
    ...scope,
    revision: counter,
    mode: isMode,
    jevSource: isJevSource,
    decision: isDecisionConfig,
    pauseReason: empty,
    error: empty,
    approval: empty,
    selection: empty,
    overlay: empty,
  }
  const sessionRecord = <S extends Shape>(fields: S) =>
    record(fields, {
      ...evidenceFields,
      pins: isPointPins,
      dragRegion: union(isPointRegion, empty),
      pointReply: union(isPointReply, empty),
    })
  const snapshot = union(
    sessionRecord({ ...common, state: literal('idle'), activity: literal('none') }),
    sessionRecord({
      ...common,
      state: literal('stopped'),
      activity: literal('none'),
      summary: record({
        shown: counter,
        completed: counter,
        approved: counter,
        cancelled: counter,
        uncertain: counter,
      }),
    }),
    sessionRecord({ ...common, state: literal('pointing'), activity: literal('selecting') }),
    sessionRecord({
      ...common,
      state: literal('observing'),
      activity: literal('resolving', 'highlighting'),
      overlay: union(isOverlayTarget, empty),
    }),
    sessionRecord({
      ...common,
      state: literal('acting'),
      mode: isExecutionMode,
      activity: literal('preparing', 'dispatching', 'verifying'),
      action: isAction,
      overlay: isOverlayTarget,
    }),
    sessionRecord({
      ...common,
      state: literal('awaiting_approval'),
      mode: isExecutionMode,
      activity: literal('approval'),
      approval: isApprovalChallenge,
      overlay: isOverlayTarget,
    }),
    sessionRecord({
      ...common,
      state: literal('paused_human'),
      canResume: bool,
      activity: literal('none'),
      pauseReason: literal(
        'manual',
        'takeover',
        'mouse',
        'keyboard',
        'pointing',
        'approvalDeclined',
        'approvalExpired',
        'escape',
        'secureInput',
        'tapLost',
        'disconnected',
        'pointingEnded',
      ),
    }),
    sessionRecord({
      ...common,
      state: literal('confirming_crop'),
      activity: literal('preview'),
      selection: isPointingSelection,
    }),
    sessionRecord({
      ...common,
      state: literal('error'),
      activity: literal('none'),
      error: isErrorCode,
    }),
  )
  const isSessionSnapshot = refine(
    snapshot,
    (s) =>
      s.jevSource === s.decision.source &&
      consistentEvidence(s) &&
      (s.via === undefined || allowsActionVia(s.mode, s.via)) &&
      (s.mode !== 'show' || (s.verified === undefined && s.observedSummary === undefined)) &&
      (s.dragRegion == null || s.state === 'pointing') &&
      (s.state !== 'stopped' || (!s.pins?.length && !s.pointReply)) &&
      (s.error === null || matchesSource(s.jevSource, s.error)) &&
      (s.state !== 'awaiting_approval' ||
        (s.approval.sessionId === s.sessionId &&
          s.approval.generation === s.generation &&
          s.approval.windowId === s.overlay.windowId &&
          s.approval.appPid === s.overlay.appPid)),
  )
  // Main supplies the current snapshot. Clear its selection synchronously on confirmation or rejection.
  function confirmsCurrentCrop(
    current: Infer<typeof isSessionSnapshot>,
    command: unknown,
    now = Date.now(),
  ): boolean {
    return (
      current.state === 'confirming_crop' &&
      counter(now) &&
      now >= current.selection.createdAt &&
      now - current.selection.createdAt < CROP_TTL_MS &&
      isSessionCommand(command) &&
      command.type === 'confirmPointingCrop' &&
      command.confirmed &&
      command.sessionId === current.sessionId &&
      command.generation === current.generation &&
      command.selectionId === current.selection.selectionId
    )
  }

  const isCommandReply = union(
    record({ ok: literal(true), snapshot: isSessionSnapshot }),
    // A competing session blocks start (409). Never expose its snapshot or owner.
    record({ ok: literal(false), error: union(isErrorCode, literal('busy_session')) }),
  )
  // Separate channels keep the original closed SessionCommand and bridge exhaustive.
  const isPointPinResult = union(
    isCommandReply,
    record({ ok: literal(false), error: literal('pin_limit', 'pin_not_found') }),
  )
  // Use a trusted live snapshot and freshly sampled private facts immediately before pasting.
  function checkPointPaste(current: unknown, command: unknown, facts: unknown): PointPasteCheck {
    if (!isPointReplyCommand(command) || command.action !== 'paste_to_target')
      return { allowed: false, reason: 'invalid_command' }
    if (
      !isSessionSnapshot(current) ||
      current.sessionId !== command.sessionId ||
      current.generation !== command.generation
    )
      return { allowed: false, reason: 'stale_generation' }
    const reply = current.pointReply
    if (!reply || reply.id !== command.replyId) return { allowed: false, reason: 'stale_reply' }
    if (!reply.canPasteToTarget)
      return { allowed: false, reason: reply.pasteBlockedReason ?? 'paste_not_allowed' }
    const reason = pointPasteBlocker(facts)
    return reason ? { allowed: false, reason } : { allowed: true }
  }

  return {
    isSessionCommand,
    isSessionSnapshot,
    confirmsCurrentCrop,
    isCommandReply,
    isPointPinResult,
    checkPointPaste,
  }
}
