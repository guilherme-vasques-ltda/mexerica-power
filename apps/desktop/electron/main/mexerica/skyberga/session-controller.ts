// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 2014] -- Keep generation changes, approval, and dispatch in one state machine. */
import { aimKey } from './aim.ts'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { createApprovalSlot } from '../../../../../../packages/skyberga/src/approval.ts'
import {
  CROP_TTL_MS,
  DEFAULT_MODE,
  isExecutionMode,
  isActionResultFor,
  SKYBERGA_MAX_PINS,
  checkPointPaste,
  isBounds,
  isCropRef,
  isPointPasteFacts,
  isPointPin,
  isPointPinCommand,
  isPointRegion,
  isPointReply,
  isPointReplyCommand,
  confirmsCurrentCrop,
  isActionIntent,
  isCuaGateResult,
  DECISION_ERRORS,
  isDecisionConfig,
  isErrorForSource,
  isGuardEvent,
  isPointingSelection,
  isSessionCommand,
  isSessionSnapshot,
  isSkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import type {
  ActionEvidence,
  ActionIntent,
  ActionResult,
  ApprovalChallenge,
  ApprovalResponse,
  CommandReply,
  CuaGateResult,
  DecisionConfig,
  PointPin,
  PointPinResult,
  PointReply,
  PointReplyResult,
  SessionSnapshot,
  SessionCommand,
  SkybergaErrorCode,
  SkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.3.ts'

import { isSurfaceIdentity, matchesProtectedApp, sameGrant, sameSurface } from './safety-gate.ts'
import type { CaptureAdmission, CaptureSurface, Surface } from './safety-gate.ts'

import { AX_GEOMETRY_TTL_MS, isFreshGeometry } from './geometry.ts'
import { redactAxLabel } from './decision-client.ts'
import type { DecisionFailure } from './decision-client.ts'
import { withinPointWindow } from './point-capture.ts'
import type { CapturePointing, ConfirmCrop, Crop, Recipient } from './point-capture.ts'
import type { PointBounds, PointOverlayGeometry, PointPinCapture } from './point-capture.ts'
import { pointReplyFailure } from './point-reply.ts'
import type { PointReplyActions, PointWindow } from './point-reply.ts'
import type { PointAim } from './pointing-wire.ts'
import { createSharedInput } from './shared-input.ts'
import { cropTab, sameTab } from './crop-tab.ts'
import type { CropTab } from './crop-tab.ts'
import {
  blockerError,
  gateError,
  pauseError,
  resolutionError,
  sameIntent,
} from './session-admission.ts'
import type { Admission } from './session-admission.ts'
import type { StepBinding } from './step-draft.ts'
import { sameSummary } from './details.ts'
import type { DriverResult, Observation } from './observation.ts'

export type { DriverResult, Observation } from './observation.ts'

export type SessionOwner = Pick<SkybergaGrant, 'deviceId' | 'userId' | 'conversationId'>
export type PauseReason = Extract<SessionSnapshot, { state: 'paused_human' }>['pauseReason']
type Summary = Extract<SessionSnapshot, { state: 'stopped' }>['summary']
/** Requests in a row nobody answered, from which the session waits for Continue. */
const MAX_UNANSWERED = 2

/** A window in the middle of a change cannot be read for an instant. */
const MAY_RECOVER: ReadonlySet<SkybergaErrorCode> = new Set(['comm_error', 'driver_error'])

type Mode = SkybergaGrant['mode']
type Timer = ReturnType<typeof setTimeout> | number
type PendingCapture = { job: AbortController; surface: CaptureSurface }
type PointScope = Pick<SkybergaGrant, 'sessionId' | 'generation'>
type StoredPin = {
  pin: PointPin
  surface: CaptureSurface
  bytes: Uint8Array
  expiresAt: number
  timer?: Timer
}
type Job = StepBinding & {
  intent: ActionIntent
  finish: (result: ActionResult) => void
  dispatched: boolean
  done: boolean
  /** The person typed or clicked in the same window, so this step was cut. */
  shared?: boolean
  /** Ends with the job, so a countdown never outlives it. */
  over: AbortController
}
type Approval = {
  challenge: ApprovalChallenge
  initial: Observation
  wake: (decision: ReturnType<ReturnType<typeof createApprovalSlot>['respond']>) => void
}

export type SessionDependencies = {
  show?: (
    intent: ActionIntent,
    signal: AbortSignal,
    geometryExpiresAt: number,
  ) => Promise<(() => boolean) | null>
  enabled: () => boolean
  blockingReason: () => PauseReason | null
  actionGate: (intent: ActionIntent) => CuaGateResult
  reviewAction?: (intent: ActionIntent, signal: AbortSignal) => Promise<CuaGateResult>
  onActionDispatched?: (intent: ActionIntent) => void
  /** `seen` is the window the caller has just looked at, so that asking does not hold the process. */
  captureGate: (grant: SkybergaGrant, seen?: Surface | null) => CaptureAdmission
  resolve?: (
    intent: ActionIntent,
    signal: AbortSignal,
  ) => Promise<
    Observation | { error: SkybergaErrorCode } | { decisionFailure: DecisionFailure } | null
  >
  observe: (intent: ActionIntent, signal: AbortSignal) => Promise<Observation | null>
  dispatch: (
    observation: Observation,
    signal: AbortSignal,
    beforeWrite: (stillReady?: () => boolean) => Promise<boolean>,
  ) => Promise<DriverResult>
  /** What a dispatched step changed on the screen, when its executor could not tell. */
  confirm?: (
    observation: Observation,
    signal: AbortSignal,
  ) => Promise<'content_changed' | 'window_changed' | null>
  /** Synchronously request termination. Resolve only after the actual executor is reaped and input is released. */
  interrupt: () => Promise<boolean>
  /** Retire only an executor whose outcome is unknown. Resolves once its input is released. */
  settle?: () => Promise<boolean>
  cleanupBlocked?: () => boolean
  recover?: (signal: AbortSignal) => Promise<boolean>
  generationChanged?: (grant: SkybergaGrant | null) => void
  capturePointing: CapturePointing
  previewLost?: () => void
  confirmCrop: ConfirmCrop
  /** The window in front, looked at without holding the process, before a crop is sent. */
  look?: (signal: AbortSignal) => Promise<Surface | null>
  pointPinCapture?: PointPinCapture
  pointReplyActions?: PointReplyActions
  decisionSettings?: () => DecisionConfig
  /** The mode a new session opens in: the last one the person chose. Show me without it. */
  startMode?: () => Mode
  /** What to ask before a step nobody asked about yet, when it sends or deletes. */
  question?: (
    intent: ActionIntent,
    aim?: Observation['aim'],
    agreed?: StepBinding['agreed'],
  ) => ((signal: AbortSignal) => Promise<boolean | 'changed'>) | null
  /**
   * What happens at the fixed lock, with no card: the step is left to the person, or it is a
   * purchase they asked for and said yes to.
   */
  atLock?: (
    lock: ApprovalChallenge['lock'] | null,
    intent: ActionIntent,
    signal: AbortSignal,
    agreed?: StepBinding['agreed'],
    aim?: Observation['aim'],
  ) => Promise<'go' | 'left' | 'cancelled' | 'changed'>
  /** The person chose this mode. */
  modeChosen?: (mode: Mode) => void
  now?: () => number
  monotonicNow?: () => number
  setTimer?: (work: () => void, delay: number) => Timer
  clearTimer?: (timer: Timer) => void
}

const noDecision: DecisionConfig = { source: 'cloud', consent: false, availability: 'offline' }
const denied = (error: SkybergaErrorCode | 'busy_session'): CommandReply => ({ ok: false, error })
const emptySummary = (): Summary => ({
  shown: 0,
  completed: 0,
  approved: 0,
  cancelled: 0,
  uncertain: 0,
})

export class SkybergaSessionController {
  private readonly deps: SessionDependencies
  private readonly slot: ReturnType<typeof createApprovalSlot>
  private readonly now: () => number
  private readonly monotonicNow: () => number
  readonly sharedInput: ReturnType<typeof createSharedInput>
  private overlayExpiresAt?: number
  private readonly setTimer: NonNullable<SessionDependencies['setTimer']>
  private readonly clearTimer: NonNullable<SessionDependencies['clearTimer']>
  private readonly listeners = new Set<
    (
      snapshot: SessionSnapshot,
      geometryExpiresAt?: number,
      pointGeometry?: PointOverlayGeometry,
    ) => void
  >()
  private readonly queue: Job[] = []
  private generation = 0
  private revision = 0
  private owner: SessionOwner | null = null
  private sessionId: string | null = null
  private mode: Mode = DEFAULT_MODE
  private before: { mode: Mode; paused: boolean } = { mode: DEFAULT_MODE, paused: false }
  private decision = noDecision
  private sessionOptOut = false
  private openedByPerson = false
  private consentRevision = 0
  private state: SessionSnapshot | null = null
  private summary = emptySummary()
  private generationAbort = new AbortController()
  private cleanup: Promise<void> | null = null
  private cleanupFailed = false
  private recovering = false
  private active?: Job
  private lastGrant: SkybergaGrant | null = null
  private approval?: Approval
  private approvalTimer?: Timer
  private unanswered = 0
  private cropTimer?: Timer
  private readonly pins: StoredPin[] = []
  private pendingPin?: PendingCapture
  private drag?: { bounds: PointBounds; expiresAt: number }
  private pointAnswer?: { reply: PointReply; window: PointWindow | null }
  private pasting?: AbortSignal
  private crop?: Crop & { surface: CaptureSurface; tab: CropTab | null }
  private pendingCrop?: PendingCapture
  private recipient?: Recipient
  private cropRecipient?: Recipient

  constructor(deps: SessionDependencies) {
    this.deps = deps
    this.now = deps.now ?? Date.now
    this.monotonicNow = deps.monotonicNow ?? (() => performance.now())
    this.sharedInput = createSharedInput(this.monotonicNow)
    this.setTimer = deps.setTimer ?? setTimeout
    this.clearTimer = deps.clearTimer ?? clearTimeout
    this.slot = createApprovalSlot(this.now)
  }

  owns(owner: SessionOwner): boolean {
    return (
      !!this.owner &&
      this.owner.deviceId === owner.deviceId &&
      this.owner.userId === owner.userId &&
      this.owner.conversationId === owner.conversationId
    )
  }

  decisionConsentRevision(): number {
    return this.consentRevision
  }

  snapshot(owner: SessionOwner): SessionSnapshot | null {
    return this.owns(owner) && this.state ? structuredClone(this.state) : null
  }

  clearOnNextInput() {
    const error = this.state?.error === 'verification_failed' ? this.state : null

    return () => {
      if (error && this.state === error) this.publish('idle', 'none')
    }
  }

  async shutdown(): Promise<void> {
    const grant = this.grant()

    if (grant)
      await this.command(grant, {
        type: 'stop',
        sessionId: grant.sessionId,
        generation: grant.generation,
      })
    await this.cleanup
  }

  grant(): SkybergaGrant | null {
    if (!this.owner || !this.sessionId || this.state?.state === 'stopped') return null

    return {
      ...this.owner,
      sessionId: this.sessionId,
      generation: this.generation,
      mode: this.mode,
    }
  }

  signalFor(grant: SkybergaGrant): AbortSignal | null {
    const current = this.grant()

    return current && sameGrant(current, grant) ? this.generationAbort.signal : null
  }

  acceptsLegacy(grant: SkybergaGrant): boolean {
    return (
      !!this.signalFor(grant) &&
      !this.active &&
      !this.pasting &&
      !this.cleanup &&
      !this.cleanupFailed &&
      (this.state?.state === 'idle' ||
        this.state?.state === 'observing' ||
        this.state?.state === 'error') &&
      !this.reason()
    )
  }

  subscribe(
    listener: (
      snapshot: SessionSnapshot,
      geometryExpiresAt?: number,
      pointGeometry?: PointOverlayGeometry,
    ) => void,
  ): () => void {
    this.listeners.add(listener)

    return () => this.listeners.delete(listener)
  }

  revokeOnDisconnect(): void {
    if (this.grant()) {
      this.pointAnswer = undefined
      this.pause('disconnected')
    }
  }

  /**
   * The person opened this session from the app, so their own mouse and keys never pause it. In the
   * window being written in, a key or a click cuts that step alone.
   */
  personStarted(): boolean {
    return this.openedByPerson && this.grant() !== null
  }

  handleGuardEvent(event: unknown, classification?: 'mouse' | 'keyboard' | 'pointing'): void {
    if (!isGuardEvent(event) || !this.current(event)) return
    if (
      event.type === 'takeover' &&
      (classification === 'mouse' || classification === 'keyboard') &&
      this.personStarted()
    ) {
      this.sharedInput.touch()
      if (this.active) this.active.shared = true

      return
    }
    const reason = event.type === 'takeover' ? (classification ?? 'takeover') : event.type

    this.pause(reason)
  }

  /** Trusted gesture bridge. Chrome/IPC callers cannot supply a native coordinate. */
  beginPointing(): void {
    if (!this.grant() || !this.deps.enabled() || this.cleanupFailed || this.reason()) return
    if (this.state?.state !== 'pointing' && this.state?.state !== 'confirming_crop')
      this.before = { mode: this.mode, paused: this.state?.state === 'paused_human' }
    this.invalidate()
    this.mode = DEFAULT_MODE
    this.pointAnswer = undefined
    this.publish('pointing', 'selecting')
  }

  /** Given up, or nothing could be taken: back to how it was before, in the mode it was. */
  leavePointing(): void {
    if (this.state?.state !== 'pointing' && this.state?.state !== 'confirming_crop') return
    this.goBack()
  }

  private goBack(): void {
    this.mode = this.before.mode
    if (this.before.paused) return this.pause('pointingEnded')
    this.invalidate()
    this.publish('idle', 'none')
  }

  endPointing(): void {
    if (this.state?.state !== 'pointing') return
    this.pause('pointingEnded')
  }

  setPointingRecipient(recipient: Recipient | null): void {
    if (this.recipient?.id === recipient?.id && this.recipient?.name === recipient?.name) return
    this.recipient = recipient ? { ...recipient } : undefined
    if (this.state?.state === 'confirming_crop') this.pause('pointingEnded')
    else if (this.pendingCrop || this.pins.length || this.pendingPin || this.drag) {
      this.clearCrop()
      this.clearPins()
      this.republish()
    }
  }

  /** Trusted pointing gesture source. The pin IPC is for the final region only. */
  setPointDragRegion(scope: PointScope, region: unknown, seen?: Surface | null): boolean {
    const grant = this.grant()

    if (!grant || !this.current(scope) || this.state?.state !== 'pointing') return false
    const bounds = isPointRegion(region) && this.captureAdmission(grant, seen) ? region : null

    if (!bounds && !this.drag) return region === null
    this.drag = bounds
      ? { bounds: { ...bounds }, expiresAt: this.monotonicNow() + AX_GEOMETRY_TTL_MS }
      : undefined
    this.republish()

    return !!bounds || region === null
  }

  async pointPins(
    owner: SessionOwner,
    input: unknown,
    authorized = () => true,
  ): Promise<PointPinResult> {
    if (!isPointPinCommand(input)) return denied('invalid_command')
    if (!this.owns(owner) || !this.deps.enabled() || !authorized()) return denied('policy_denied')
    if (!this.current(input)) return denied('stale_generation')
    if (input.type === 'clearPins') {
      this.clearPins()
      this.republish()

      return this.reply()
    }
    if (input.type === 'removePin') {
      const index = this.pins.findIndex(({ pin }) => pin.pinId === input.pinId)

      if (index < 0) return { ok: false, error: 'pin_not_found' }
      this.erasePin(index)
      this.republish()

      return this.reply()
    }
    const grant = this.grant()
    const capture = this.deps.pointPinCapture

    if (!grant || !capture || this.state?.state !== 'pointing') return denied('policy_denied')
    const before = this.captureAdmission(grant)

    if (!before) return denied('policy_denied')
    if (this.pins.length >= SKYBERGA_MAX_PINS) return { ok: false, error: 'pin_limit' }
    const pinBlocker = this.reason()

    if (pinBlocker) return denied(blockerError(pinBlocker))
    if (this.pendingPin) return denied('busy_human')
    if (this.cleanup || this.cleanupFailed) return denied('comm_error')

    const job = new AbortController()

    this.pendingPin = { job, surface: before }
    const { signal } = job
    const region = input.type === 'addRegionPin' ? { ...input.bounds } : undefined
    const current = (): SkybergaErrorCode | null => {
      if (!this.current(input)) return 'stale_generation'
      if (signal.aborted || this.state?.state !== 'pointing') return 'cancelled'
      if (!authorized()) return 'policy_denied'
      const surface = this.captureAdmission(grant)

      return !surface ? 'policy_denied' : !sameSurface(before, surface) ? 'target_changed' : null
    }

    let bytes: Uint8Array | null = null

    try {
      const target = await capture.locate(grant, { ...before }, region, signal)
      const rejected = current()

      if (rejected) return denied(rejected)
      if (
        !target ||
        !isBounds(target.bounds) ||
        !isBounds(target.windowBounds) ||
        !withinPointWindow(target.bounds, target.windowBounds) ||
        (region && !isDeepStrictEqual(target.bounds, region)) ||
        !isFreshGeometry(target.geometryExpiresAt, this.monotonicNow())
      )
        return denied('target_changed')

      const capturedAt = this.now()
      const pinId = randomUUID()
      const bounds = { ...target.bounds }
      const appName = redactAxLabel(target.appName) || 'App'
      const elementLabel = region ? '' : redactAxLabel(target.elementLabel)

      bytes = await capture.crop(
        grant,
        { ...before },
        { ...bounds },
        signal,
        () => current() === null && isFreshGeometry(target.geometryExpiresAt, this.monotonicNow()),
      )
      const invalid = current()

      if (invalid) return denied(invalid)
      if (!bytes?.byteLength) return denied('driver_error')
      if (!isFreshGeometry(target.geometryExpiresAt, this.monotonicNow()))
        return denied('target_changed')
      const ttl = capturedAt + CROP_TTL_MS - this.now()

      if (ttl <= 0 || ttl > CROP_TTL_MS) return denied('target_changed')

      const pin = {
        pinId,
        index: this.pins.length + 1,
        kind: region ? 'region' : 'ax',
        bounds,
        appName,
        elementLabel,
        capturedAt,
        cropRef: 'crop-' + pinId,
      }

      if (!isPointPin(pin)) return denied('driver_error')
      const saved: StoredPin = { pin, surface: before, bytes, expiresAt: target.geometryExpiresAt }

      saved.timer = this.setTimer(() => {
        const index = this.pins.indexOf(saved)

        if (index < 0) return
        this.erasePin(index)
        this.republish()
      }, ttl)
      this.pins.push(saved)
      bytes = null
      this.drag = undefined
      this.republish()

      return this.reply()
    } catch {
      return denied(current() ?? 'driver_error')
    } finally {
      bytes?.fill(0)
      if (this.pendingPin?.job === job) this.pendingPin = undefined
    }
  }

  /** Accept the trusted conversation response and the target bound by the pointing flow. */
  setPointReply(scope: PointScope, reply: unknown, window: PointWindow | null): boolean {
    if (!this.deps.enabled() || !this.current(scope) || !isPointReply(reply)) return false
    if (
      window &&
      !isPointPasteFacts({
        expectedWindow: window,
        currentWindow: window,
        targetProtected: false,
        sensitiveInput: false,
      })
    )
      return false
    const safeReply: PointReply =
      reply.canPasteToTarget && !window
        ? { ...reply, canPasteToTarget: false, pasteBlockedReason: 'target_unavailable' }
        : structuredClone(reply)

    this.pointAnswer = { reply: safeReply, window: window && { ...window } }
    this.republish()

    return true
  }

  async pointReply(
    owner: SessionOwner,
    input: unknown,
    authorized = () => true,
  ): Promise<PointReplyResult | null> {
    if (!isPointReplyCommand(input)) return null
    const fail = (reason: Exclude<PointReplyResult, { ok: true }>['reason']) =>
      pointReplyFailure(input, reason)

    if (!this.owns(owner) || !this.deps.enabled() || !authorized()) return fail('policy_denied')
    if (!this.current(input)) return fail('stale_generation')
    const answer = this.pointAnswer
    const actions = this.deps.pointReplyActions

    if (!answer || answer.reply.id !== input.replyId) return fail('stale_reply')

    try {
      if (input.action === 'copy') {
        if (!actions) return fail('comm_error')
        actions.copy(answer.reply.text)
      } else if (input.action === 'open_conversation') {
        if (!actions?.openConversation) return fail('comm_error')
        actions.openConversation({
          conversationId: owner.conversationId,
          sessionId: input.sessionId,
          generation: input.generation,
          replyId: input.replyId,
        })
      } else {
        const grant = this.grant()

        if (grant?.mode === 'background') return fail('paste_not_allowed')
        const window = answer.window
        let blocked: Exclude<PointReplyResult, { ok: true }>['reason'] = 'paste_not_allowed'
        const authorize = () => {
          if (!this.deps.enabled() || !authorized()) {
            blocked = 'policy_denied'

            return false
          }
          if (!this.current(input)) {
            blocked = 'stale_generation'

            return false
          }
          if (this.pointAnswer !== answer) {
            blocked = 'stale_reply'

            return false
          }
          let live

          try {
            live = grant && window && actions?.pasteFacts?.(grant, { ...window })
          } catch {
            blocked = 'target_unavailable'

            return false
          }
          const check = checkPointPaste(
            this.state,
            input,
            live && {
              expectedWindow: window,
              currentWindow: live.currentWindow,
              targetProtected: live.targetProtected,
              sensitiveInput: live.sensitiveInput,
            },
          )

          if (!check.allowed) {
            blocked = check.reason === 'invalid_command' ? 'policy_denied' : check.reason

            return false
          }
          const age = this.now() - answer.reply.createdAt

          if (age < 0 || age >= CROP_TTL_MS) {
            blocked = 'target_unavailable'

            return false
          }
          if (live?.allowed !== true || this.cleanup || this.cleanupFailed || this.active) {
            blocked = 'paste_not_allowed'

            return false
          }

          return true
        }

        if (this.pasting || !actions?.preparePaste) return fail('paste_not_allowed')
        if (!authorize() || !window) return fail(blocked)
        const signal = this.generationAbort.signal

        this.pasting = signal
        let prepared

        try {
          prepared = await actions.preparePaste(answer.reply.text, { ...window }, signal)
          if (!authorize()) return fail(blocked)
          if (!prepared) return fail('target_unavailable')
          const write = typeof prepared === 'function' ? prepared : prepared.write

          if (!(await write())) return fail('comm_error')
        } finally {
          if (prepared && typeof prepared !== 'function') prepared.discard()
          if (this.pasting === signal) this.pasting = undefined
        }
      }

      return { ...input, ok: true }
    } catch {
      return fail('comm_error')
    }
  }

  async capturePointing({
    endOnFailure = false,
    aim,
    seen,
  }: { endOnFailure?: boolean; aim?: PointAim; seen?: Surface | null } = {}): Promise<boolean> {
    // Letting go quickly: what was under way is still being stopped.
    if (this.cleanup) await this.cleanup
    const grant = this.grant()
    const recipient = this.recipient
    const failed = () => {
      if (endOnFailure) this.endPointing()

      return false
    }

    if (this.pendingCrop) return false
    if (
      !grant ||
      !recipient ||
      this.cleanup ||
      this.cleanupFailed ||
      this.state?.state !== 'pointing'
    )
      return failed()
    const before = this.captureAdmission(grant, seen)

    if (!before) return failed()

    const pending = { job: new AbortController(), surface: before }

    this.pendingCrop = pending
    const { signal } = pending.job
    let crop: Crop | null = null

    try {
      try {
        crop = await this.deps.capturePointing(recipient, signal, { ...before }, aim)
      } catch {
        // A failed capture follows the same gesture handling as an empty result.
      }
      if (signal.aborted) return false
      if (!crop) return failed()
      const now = this.now()
      const after = this.captureAdmission(grant, crop.seen)

      if (
        signal.aborted ||
        this.recipient !== recipient ||
        this.state?.state !== 'pointing' ||
        !after ||
        !sameSurface(before, after) ||
        !isPointingSelection(crop.selection) ||
        crop.selection.windowId !== before.windowId ||
        crop.selection.appPid !== before.appPid ||
        crop.selection.recipientName !== recipient.name ||
        now < crop.selection.createdAt ||
        now >= crop.selection.createdAt + CROP_TTL_MS
      ) {
        crop.bytes.fill(0)
        crop = null
        if (signal.aborted) return false

        return failed()
      }
      const stored = {
        selection: structuredClone(crop.selection),
        bytes: crop.bytes,
        surface: before,
        tab: sameTab(cropTab(seen), cropTab(crop.seen)) ? cropTab(seen) : null,
      }

      crop = null
      this.pendingCrop = undefined
      this.crop = stored
      this.cropRecipient = recipient
      this.cropTimer = this.setTimer(
        () => {
          if (this.crop === stored) this.pause('pointingEnded')
        },
        stored.selection.createdAt + CROP_TTL_MS - now,
      )
      this.publish('confirming_crop', 'preview', { selection: stored.selection })

      return true
    } finally {
      // A capture adapter can return pixels after its abort has already been delivered.
      crop?.bytes.fill(0)
      if (this.pendingCrop === pending) this.pendingCrop = undefined
    }
  }

  /** The window of a crop in sight: the same in everything, or the same tab with another title. */
  private cropStands(
    crop: { surface: CaptureSurface; tab: CropTab | null },
    surface: CaptureSurface,
    seen?: Surface | null,
  ): boolean {
    return sameSurface(crop.surface, surface) || sameTab(crop.tab, cropTab(seen))
  }

  readCropPreview(owner: SessionOwner, ref: string, seen?: Surface | null): Uint8Array | null {
    if (!this.owns(owner) || !isCropRef(ref)) return null
    const index = this.pins.findIndex(({ pin }) => pin.cropRef === ref)
    const pinned = this.pins[index]

    if (pinned) {
      const grant = this.grant()
      const current = grant && this.captureAdmission(grant, seen)
      const age = this.now() - pinned.pin.capturedAt

      if (!current) return null
      if (age < 0 || age >= CROP_TTL_MS || !sameSurface(current, pinned.surface)) {
        this.erasePin(index)
        this.republish()

        return null
      }

      return Uint8Array.from(pinned.bytes)
    }
    const crop = this.crop

    if (
      !this.owns(owner) ||
      !crop ||
      this.cropRecipient !== this.recipient ||
      crop.selection.cropPreviewRef !== ref
    )
      return null
    const grant = this.grant()
    const surface = grant && this.captureAdmission(grant, seen)

    if (
      !surface ||
      !this.cropStands(crop, surface, seen) ||
      this.now() >= crop.selection.createdAt + CROP_TTL_MS
    ) {
      const blocker = this.reason()

      if (blocker) this.pause(blocker)
      else this.leavePointing()
      this.deps.previewLost?.()

      return null
    }

    return Uint8Array.from(crop.bytes)
  }

  async command(owner: SessionOwner, input: unknown): Promise<CommandReply> {
    if (!isSessionCommand(input)) return denied('invalid_command')
    if (input.type === 'start') {
      if (!this.deps.enabled() || input.conversationId !== owner.conversationId)
        return denied('policy_denied')
      if (this.grant()) return denied('busy_session')
      if (this.cleanup || this.cleanupFailed) return denied('comm_error')
      const sessionId = randomUUID()
      const mode: Mode = this.deps.startMode?.() ?? DEFAULT_MODE
      const grant = { ...owner, sessionId, generation: this.generation + 1, mode }

      if (!isSkybergaGrant(grant)) return denied('invalid_command')
      const settings = this.deps.decisionSettings?.() ?? noDecision

      if (!isDecisionConfig(settings)) return denied('comm_error')
      this.owner = { ...owner }
      this.sessionId = sessionId
      this.mode = mode
      this.sessionOptOut = false
      this.openedByPerson = true
      this.decision = { ...settings }
      this.summary = emptySummary()
      this.unanswered = 0
      this.recipient = undefined
      this.pointAnswer = undefined
      this.advance()
      this.publish('idle', 'none')

      return this.reply()
    }
    if (!this.owns(owner)) return denied('policy_denied')
    if (!this.current(input)) return denied('stale_generation')
    if (input.type !== 'stop' && !this.deps.enabled()) {
      this.refreshResumeAvailability()

      return denied('policy_denied')
    }

    switch (input.type) {
      case 'stop':
        this.pointAnswer = undefined
        this.invalidate()
        this.publish('stopped', 'none', { summary: { ...this.summary } })
        break
      case 'pause':
        this.pause('manual')
        break
      case 'resume': {
        if (this.state?.state !== 'paused_human' && this.state?.state !== 'error')
          return denied('invalid_command')
        // The next request works after an error. Preserve explicit recovery for this command.
        if (this.state.state === 'error' && (this.cleanupFailed || this.reason() === 'tapLost')) {
          await this.recoverForResume()
          if (!this.current(input)) return denied('stale_generation')
        }
        const blocked = this.resumeError()

        if (blocked || (this.state.state === 'paused_human' && !this.state.canResume)) {
          this.refreshResumeAvailability()

          return denied(blocked ?? 'busy_human')
        }
        this.unanswered = 0
        this.advance()
        this.publish('idle', 'none')
        break
      }
      case 'setMode': {
        if (input.mode === this.mode) break
        if (this.state?.state === 'pointing' || this.state?.state === 'confirming_crop')
          return denied('busy_human')
        const modeBlocker = isExecutionMode(input.mode) ? this.reason() : null

        if (modeBlocker) return denied(blockerError(modeBlocker))
        if (isExecutionMode(input.mode) && (this.cleanup || this.cleanupFailed))
          return denied('comm_error')
        const previous = this.state

        this.invalidate()
        this.mode = input.mode
        this.deps.modeChosen?.(input.mode)
        if (previous?.state === 'paused_human') {
          this.publish('paused_human', 'none', { pauseReason: previous.pauseReason })
        } else {
          this.publish('idle', 'none')
        }
        break
      }
      case 'beginPointing': {
        const blocker = this.reason()

        if (blocker) return denied(blockerError(blocker))
        if (this.cleanupFailed) return denied('comm_error')
        this.beginPointing()
        break
      }
      case 'endPointing':
        if (this.state?.state !== 'pointing') return denied('invalid_command')
        this.endPointing()
        break
      case 'confirmPointingCrop':
        return this.confirm(input)
      case 'respondApproval':
        return this.respond(input)
      case 'configureDecision': {
        const saved = this.deps.decisionSettings?.()

        if (saved && (input.source !== saved.source || (input.consent && !saved.consent)))
          return denied('policy_denied')
        const candidate = saved ?? {
          source: input.source,
          consent: input.consent,
          availability: 'offline',
        }

        if (!isDecisionConfig(candidate)) return denied('comm_error')
        this.sessionOptOut = !input.consent
        this.applyDecision(candidate)
      }
    }

    return this.reply()
  }

  /**
   * `signal` drops the action while nothing was sent, with its approval card. With `place` it only
   * goes to a window that still shows exactly that.
   */
  run(
    intent: ActionIntent,
    binding: StepBinding & { signal?: AbortSignal } = {},
  ): Promise<ActionResult> {
    const { signal, place, moved, draft, agreed, held, goesOn, retried, onLocked, expand } = binding

    if (!isActionIntent(intent)) throw new TypeError('Invalid Skyberga intent')
    const grant = this.grant()

    if (!grant || !this.current(intent.grant))
      return Promise.resolve(this.actionFailure(intent, 'stale_generation', false))
    if (!sameGrant(grant, intent.grant))
      return Promise.resolve(this.actionFailure(intent, 'policy_denied', false))
    if (this.cleanup || this.cleanupFailed)
      return Promise.resolve(this.actionFailure(intent, 'comm_error', false))
    if (this.pasting) return Promise.resolve(this.actionFailure(intent, 'busy_human', false))
    const blocker = this.reason()

    if (blocker) return Promise.resolve(this.actionFailure(intent, blockerError(blocker), false))
    if (this.state?.state === 'paused_human')
      return Promise.resolve(this.actionFailure(intent, pauseError(this.state.pauseReason), false))
    if (this.state?.state === 'pointing' || this.state?.state === 'confirming_crop')
      return Promise.resolve(this.actionFailure(intent, 'busy_human', false))
    const gate = this.admit(intent)

    if (gate.kind !== 'allowed')
      return Promise.resolve(this.actionFailure(intent, gateError(gate), false))
    if (this.queue.length >= 32)
      return Promise.resolve(this.actionFailure(intent, 'busy_human', false))

    return new Promise((resolve) => {
      const drop = () => this.dropJob(job)
      const job: Job = {
        intent: structuredClone(intent),
        finish: (result) => {
          signal?.removeEventListener('abort', drop)
          resolve(result)
        },
        dispatched: false,
        done: false,
        ...(place !== undefined && { place }),
        ...(moved && { moved }),
        ...(draft && { draft }),
        ...(agreed && { agreed }),
        ...(held && { held }),
        ...(expand !== undefined && { expand }),
        ...(goesOn && { goesOn }),
        ...(retried && { retried }),
        ...(onLocked && { onLocked }),
        over: new AbortController(),
      }

      this.queue.push(job)
      if (signal?.aborted) return drop()
      signal?.addEventListener('abort', drop, { once: true })
      this.pump()
    })
  }

  private reason(): PauseReason | null {
    try {
      return this.deps.blockingReason()
    } catch {
      return 'tapLost'
    }
  }

  private resumeError(): SkybergaErrorCode | null {
    try {
      if (!this.deps.enabled()) return 'policy_denied'
      if (this.cleanup || this.cleanupFailed || this.recovering || this.deps.cleanupBlocked?.())
        return 'comm_error'
      const blocker = this.reason()

      return blocker ? blockerError(blocker) : null
    } catch {
      return 'comm_error'
    }
  }

  /** Only the availability changes. A healthy signal never grants a generation. */
  refreshResumeAvailability(): void {
    const paused = this.state

    if (paused?.state !== 'paused_human' || !this.current(paused)) return
    const canResume = this.resumeError() === null

    if (paused.canResume !== canResume)
      this.setSnapshot({ ...paused, canResume, revision: ++this.revision })
  }

  private needsRecovery(): boolean {
    const blocker = this.reason()

    if (blocker) return blocker === 'tapLost'

    return this.cleanupFailed || Boolean(this.deps.cleanupBlocked?.())
  }

  /** Recovery can run while the button is disabled. Never resume from this callback. */
  async recoverForResume(): Promise<void> {
    this.refreshResumeAvailability()
    if (this.state?.state !== 'paused_human' && this.state?.state !== 'error') return
    if (this.cleanup || this.recovering || !this.deps.recover) return
    const signal = this.generationAbort.signal

    try {
      if (!this.deps.enabled() || !this.needsRecovery()) return
      this.recovering = true
      const recovered = await this.deps.recover(signal)

      if (!signal.aborted) this.cleanupFailed = !recovered
    } catch {
      // A failed attempt leaves the session paused until recovery is confirmed.
      if (!signal.aborted) this.cleanupFailed = true
    } finally {
      this.recovering = false
      this.refreshResumeAvailability()
    }
  }

  private current(scope: { sessionId: string; generation: number }): boolean {
    return (
      this.state?.state !== 'stopped' &&
      scope.sessionId === this.sessionId &&
      scope.generation === this.generation
    )
  }

  private reply(): CommandReply {
    return this.state
      ? { ok: true, snapshot: structuredClone(this.state) }
      : denied('invalid_command')
  }

  private notifyGrant(grant: SkybergaGrant | null): void {
    if (isDeepStrictEqual(this.lastGrant, grant)) return
    this.lastGrant = grant
    try {
      this.deps.generationChanged?.(grant ? { ...grant } : null)
    } catch {
      this.cleanupFailed = true
    }
  }

  private advance(): void {
    this.generation++
    this.revision = 0
    this.generationAbort = new AbortController()
  }

  private invalidate(): void {
    const previous = this.generationAbort

    this.generation++
    this.revision = 0
    this.generationAbort = new AbortController()
    this.slot.revoke()
    this.clearApproval()
    this.clearCrop()
    this.clearPins()
    this.pasting = undefined
    const executing = this.active

    this.active = undefined
    if (executing) this.finishInterrupted(executing)
    for (const queued of this.queue.splice(0)) this.finishInterrupted(queued)
    previous.abort()
    // New state is published only after the interrupt has been requested.
    const pending = this.cleanup

    try {
      const current = this.deps.interrupt()

      this.trackCleanup(Promise.all([pending, current]).then(([, ok]) => ok))
    } catch {
      this.cleanupFailed = true
    }
    this.notifyGrant(null)
  }

  private trackCleanup(result: Promise<boolean>): void {
    const wait = result
      .then(
        (ok) => {
          if (!ok) this.cleanupFailed = true
        },
        () => {
          this.cleanupFailed = true
        },
      )
      .finally(() => {
        if (this.cleanup !== wait) return
        this.cleanup = null
        this.refreshResumeAvailability()
      })

    this.cleanup = wait
  }

  private pause(reason: PauseReason): void {
    this.invalidate()
    this.publish('paused_human', 'none', { pauseReason: reason })
  }

  private publish(
    state: SessionSnapshot['state'],
    activity: SessionSnapshot['activity'],
    specific = {},
    geometryExpiresAt?: number,
  ): void {
    this.setSnapshot(
      {
        sessionId: this.sessionId,
        generation: this.generation,
        revision: ++this.revision,
        mode: this.mode,
        state,
        activity,
        jevSource: this.decision.source,
        decision: this.decision,
        pauseReason: null,
        error: null,
        approval: null,
        selection: null,
        overlay: null,
        ...specific,
        ...(state === 'paused_human' ? { canResume: this.resumeError() === null } : {}),
      },
      geometryExpiresAt,
    )
  }

  private setSnapshot(value: unknown, geometryExpiresAt?: number): void {
    const { pins: _pins, dragRegion: _drag, pointReply: _reply, ...base } = value as SessionSnapshot
    const config = base.decision
    const errors =
      config.source === 'gemini' || config.source === 'openai'
        ? DECISION_ERRORS[config.source]
        : null
    const availability =
      errors && base.state === 'error'
        ? base.error === errors.missing_key
          ? 'missing_key'
          : base.error === errors.invalid_key
            ? 'invalid_key'
            : base.error === errors.failed || base.error === errors.unavailable
              ? 'offline'
              : config.availability
        : config.availability
    const point = {
      ...base,
      decision: { ...config, availability },
      ...(this.pins.length ? { pins: this.pins.map(({ pin }) => pin) } : {}),
      ...(this.drag && base.state === 'pointing' ? { dragRegion: this.drag.bounds } : {}),
      ...(this.pointAnswer && base.state !== 'stopped'
        ? { pointReply: this.pointAnswer.reply }
        : {}),
    }

    if (!isSessionSnapshot(point)) throw new Error('Invalid internal Skyberga snapshot')
    const snapshot: SessionSnapshot =
      point.state === 'observing' &&
      point.overlay &&
      !isFreshGeometry(geometryExpiresAt ?? NaN, this.monotonicNow())
        ? { ...point, activity: 'resolving', overlay: null }
        : point
    // Keep AX timing in main. It is never attached to the frozen renderer snapshot.
    const displayExpiresAt = snapshot.overlay ? geometryExpiresAt : undefined

    this.state = snapshot
    this.overlayExpiresAt = displayExpiresAt
    const authorizing =
      snapshot.state === 'idle' ||
      snapshot.state === 'error' ||
      snapshot.state === 'observing' ||
      snapshot.state === 'acting' ||
      snapshot.state === 'awaiting_approval' ||
      snapshot.state === 'pointing' ||
      snapshot.state === 'confirming_crop'

    const pointGeometry =
      snapshot.pins || snapshot.dragRegion
        ? {
            pins: this.pins.map(({ pin, expiresAt }) => ({ pinId: pin.pinId, expiresAt })),
            dragExpiresAt: this.drag?.expiresAt,
          }
        : undefined

    this.notifyGrant(authorizing ? this.grant() : null)
    for (const listener of this.listeners) {
      try {
        listener(
          structuredClone(snapshot),
          displayExpiresAt,
          pointGeometry && structuredClone(pointGeometry),
        )
      } catch {
        // A disappearing renderer cannot invalidate the native controller.
      }
    }
  }

  // The host calls this synchronously after a settings write, even while the grant is paused.
  refreshDecisionSettings(): void {
    if (!this.grant()) return
    const saved = this.deps.decisionSettings?.()

    if (isDecisionConfig(saved)) this.applyDecision(saved)
  }

  private applyDecision(saved: DecisionConfig): void {
    const next = { ...saved, consent: saved.consent && !this.sessionOptOut }

    if (isDeepStrictEqual(this.decision, next)) return
    if (!next.consent || next.source !== this.decision.source || next.model !== this.decision.model)
      this.consentRevision++
    this.decision = next
    this.republish()
  }

  private republish(): void {
    if (this.state)
      this.setSnapshot(
        {
          ...this.state,
          ...(this.state.state === 'paused_human'
            ? { canResume: this.resumeError() === null }
            : {}),
          // A failure from the previous provider cannot be attributed to the newly selected one.
          ...(this.state.error && !isErrorForSource(this.decision.source, this.state.error)
            ? { error: 'comm_error' }
            : {}),
          decision: this.decision,
          jevSource: this.decision.source,
          revision: ++this.revision,
        },
        this.overlayExpiresAt,
      )
  }

  /** Trusted settings and policy sources call this when publishing protected apps. */
  pointProtectionChanged(protectedApps: readonly string[]): void {
    if (!protectedApps.length) return
    const affected = (surface: CaptureSurface) =>
      !surface.bundleId || matchesProtectedApp(protectedApps, surface)
    const pending =
      this.pendingPin && affected(this.pendingPin.surface) ? this.pendingPin : undefined

    if (pending) this.pendingPin = undefined
    const revokeCrop =
      (this.crop && affected(this.crop.surface)) ||
      (this.pendingCrop && affected(this.pendingCrop.surface))
    let changed = !!pending || !!revokeCrop

    for (let index = this.pins.length - 1; index >= 0; index--) {
      if (!affected(this.pins[index]!.surface)) continue
      this.erasePin(index)
      changed = true
    }
    if (!changed) return
    this.drag = undefined
    if (revokeCrop) this.clearCrop()
    pending?.job.abort()
    this.publishCaptureRevocation()
  }

  private publishCaptureRevocation(): void {
    if (this.state?.state === 'confirming_crop' && !this.crop) this.publish('pointing', 'selecting')
    else this.republish()
  }

  private erasePin(index: number): void {
    const [item] = this.pins.splice(index, 1)

    if (!item) return
    if (item.timer !== undefined) this.clearTimer(item.timer)
    item.bytes.fill(0)
    this.pins.forEach((entry, i) => {
      entry.pin = { ...entry.pin, index: (i + 1) as PointPin['index'] }
    })
  }

  private clearPins(): void {
    const pending = this.pendingPin

    this.pendingPin = undefined
    this.drag = undefined
    // Older snapshots can hold the small immutable descriptors, never the bytes.
    for (const { bytes, timer } of this.pins.splice(0)) {
      if (timer !== undefined) this.clearTimer(timer)
      bytes.fill(0)
    }
    pending?.job.abort()
  }

  private clearCrop(): void {
    const pending = this.pendingCrop

    this.pendingCrop = undefined
    if (this.cropTimer !== undefined) this.clearTimer(this.cropTimer)
    this.cropTimer = undefined
    this.crop?.bytes.fill(0)
    this.crop = undefined
    this.cropRecipient = undefined
    pending?.job.abort()
  }

  /** Undefined leaves the look to the gate, which then holds the title to be the same. */
  private async lookAtCrop(
    look: NonNullable<SessionDependencies['look']>,
  ): Promise<Surface | undefined> {
    return (await look(this.generationAbort.signal).catch(() => null)) ?? undefined
  }

  private async confirm(
    input: Extract<SessionCommand, { type: 'confirmPointingCrop' }>,
  ): Promise<CommandReply> {
    const asked = this.crop
    const seen =
      asked && input.confirmed && this.deps.look ? await this.lookAtCrop(this.deps.look) : undefined
    // From here to the pause nothing waits. Whatever happened during the look is seen here.
    const current = this.state
    const crop = this.crop
    const recipient = this.cropRecipient

    if (
      asked !== crop ||
      current?.state !== 'confirming_crop' ||
      !crop ||
      !recipient ||
      current.selection.selectionId !== input.selectionId
    )
      return denied('invalid_command')
    const grant = this.grant()
    const surface = input.confirmed && grant && this.captureAdmission(grant, seen)
    const confirmed =
      current === this.state &&
      crop === this.crop &&
      recipient === this.recipient &&
      confirmsCurrentCrop(current, input, this.now()) &&
      !!surface &&
      this.cropStands(crop, surface, seen)
    const bytes = confirmed ? Uint8Array.from(crop.bytes) : null
    let failed = false

    this.pause('pointingEnded')
    const { signal } = this.generationAbort

    if (bytes) {
      try {
        const paused = this.grant()

        if (
          this.recipient !== recipient ||
          !paused ||
          !grant ||
          paused.sessionId !== grant.sessionId ||
          paused.generation !== grant.generation + 1 ||
          this.state?.state !== 'paused_human'
        ) {
          bytes.fill(0)

          return denied('cancelled')
        }
        await this.deps.confirmCrop(recipient, bytes, {
          grant: paused,
          signal,
          selectionId: input.selectionId,
          expiresAt: current.selection.createdAt + CROP_TTL_MS,
          ...(input.cropOnly && { cropOnly: input.cropOnly }),
        })
        if (signal.aborted || this.recipient !== recipient) return denied('cancelled')
      } catch {
        bytes.fill(0)
        failed = true
      }
    }

    if (input.confirmed && !confirmed) return denied('cancelled')
    // Answered, sent or not: it goes on as it was, with nothing to press.
    if (!signal.aborted && !this.reason()) this.goBack()

    return failed ? denied('comm_error') : this.reply()
  }

  private respond(input: ApprovalResponse): CommandReply {
    const approval = this.approval

    if (!approval || this.state?.state !== 'awaiting_approval') return denied('approval_invalid')
    const result = this.slot.respond(input)

    if (result === 'denied' || result === 'reobserve') this.unanswered = 0
    if (result === 'denied') this.pause('approvalDeclined')
    else if (result === 'reobserve') {
      this.summary.approved++
      this.publish('observing', 'resolving')
    }
    if (result === 'approval_invalid') return denied(result)
    approval.wake(result)

    return result === 'approval_expired' ? denied(result) : this.reply()
  }

  private clearApproval(): void {
    if (this.approvalTimer !== undefined) this.clearTimer(this.approvalTimer)
    this.approvalTimer = undefined
    const approval = this.approval

    this.approval = undefined
    approval?.wake('approval_invalid')
  }

  private captureAdmission(grant: SkybergaGrant, seen?: Surface | null): CaptureSurface | null {
    try {
      const current = this.grant()

      if (
        this.deps.enabled() &&
        grant.mode !== 'background' &&
        current &&
        sameGrant(current, grant)
      ) {
        const result = this.deps.captureGate(grant, seen)

        if (result.kind === 'allowed' && isSurfaceIdentity(result.surface)) {
          const { windowId, appPid, identity, bundleId, appName } = result.surface

          return {
            windowId,
            appPid,
            identity,
            ...(bundleId === undefined ? {} : { bundleId }),
            ...(appName === undefined ? {} : { appName }),
          }
        }
      }
    } catch {
      // Unavailable capture evidence is a denial too.
    }
    // Secure Input and a newly protected surface can be sampled before a native event arrives.
    if (this.crop || this.pendingCrop || this.pins.length || this.pendingPin || this.drag) {
      this.clearCrop()
      this.clearPins()
      this.publishCaptureRevocation()
    }

    return null
  }

  private admit(intent: ActionIntent, checked?: CuaGateResult): Admission {
    try {
      const grant = this.grant()

      if (!this.deps.enabled() || !grant || !sameGrant(grant, intent.grant))
        return { kind: 'policy_denied', status: 403 }
      if (this.cleanup || this.cleanupFailed) return { kind: 'comm_error' }
      const blocker = this.reason()

      if (blocker) return { kind: 'blocked', error: blockerError(blocker) }
      const result = checked ?? this.deps.actionGate(intent)

      return isCuaGateResult(result) ? result : { kind: 'comm_error' }
    } catch {
      return { kind: 'comm_error' }
    }
  }

  /** What already left for the window is followed to its end; anything before that is not sent. */
  private dropJob(job: Job): void {
    if (job.done || job.dispatched) return
    const waiting = this.queue.indexOf(job)

    if (waiting >= 0) this.queue.splice(waiting, 1)
    this.finishInterrupted(job)
    if (this.active !== job) return
    this.slot.revoke()
    this.clearApproval()
    this.publish('idle', 'none')
  }

  private pump(): void {
    if (this.active || !this.queue.length) return
    const job = this.queue.shift()!

    this.active = job
    void this.execute(job, this.generationAbort.signal)
      .catch(() => {
        if (job.done) return
        const result = this.actionFailure(job.intent, 'driver_error', job.dispatched)

        return job.dispatched
          ? this.endUncertain(job, result, 'driver_error')
          : this.endFailed(job, result, 'driver_error')
      })
      .finally(() => {
        if (this.active === job) this.active = undefined
        this.pump()
      })
  }

  private async execute(job: Job, signal: AbortSignal): Promise<void> {
    const request = job.intent
    const read = request.action === 'show' || request.action === 'get_browser_state'

    this.publish('observing', 'resolving')
    // This step was planned before the person was done, so it ends here and the next one looks again.
    if (!read && this.sharedInput.active() && (await this.sharedInput.waited(signal))) {
      if (job.done || signal.aborted) return
      job.shared = true

      return this.failJob(job, 'busy_human')
    }
    if (signal.aborted) return
    const gate = this.admit(request, await this.deps.reviewAction?.(request, signal))

    if (signal.aborted || job.done) return
    if (gate.kind !== 'allowed') return this.failJob(job, gateError(gate))
    const consentRevision = this.consentRevision
    const observed = await (this.deps.resolve ?? this.deps.observe)(request, signal)

    if (job.done || signal.aborted) return
    if (consentRevision !== this.consentRevision) return this.failJob(job, 'cancelled')
    if (observed && !('intent' in observed)) {
      const error = 'error' in observed ? observed.error : observed.decisionFailure

      return this.failJob(job, resolutionError(this.decision.source, error))
    }
    if (
      !observed ||
      !isFreshGeometry(observed.geometryExpiresAt, this.monotonicNow()) ||
      !sameIntent(request, observed.intent, !!this.deps.resolve)
    )
      return this.failJob(job, 'target_changed')
    if (job.place !== undefined && observed.place?.() !== job.place)
      return this.failJob(job, 'target_changed')
    if (job.moved?.(observed.tab?.())) return this.failJob(job, 'target_changed')
    const initial = { ...observed, intent: structuredClone(observed.intent) }
    const observedGate = this.admit(
      initial.intent,
      await this.deps.reviewAction?.(initial.intent, signal),
    )

    if (signal.aborted || job.done) return
    if (consentRevision !== this.consentRevision) return this.failJob(job, 'cancelled')
    if (observedGate.kind !== 'allowed') return this.failJob(job, gateError(observedGate))
    if (request.action === 'show') {
      this.publish(
        'observing',
        'highlighting',
        { overlay: initial.intent.target },
        initial.geometryExpiresAt,
      )
      if (job.done || signal.aborted) return
      const visible = await this.deps.show?.(initial.intent, signal, initial.geometryExpiresAt)

      if (job.done || signal.aborted) return
      const gate = this.admit(initial.intent)

      if (gate.kind !== 'allowed') return this.failJob(job, gateError(gate))
      if (!isFreshGeometry(initial.geometryExpiresAt, this.monotonicNow()))
        return this.failJob(job, 'target_changed')
      if (!visible?.()) return this.failJob(job, 'driver_error')
      this.summary.shown++
      this.complete(job, this.verified(job))

      return
    }
    if (read) return this.dispatch(job, initial, signal)
    if (!initial.redactedSummary || !initial.identity) return this.failJob(job, 'policy_denied')
    if (initial.leaves) {
      job.onLocked?.()
      this.complete(job, this.actionFailure(job.intent, 'policy_denied', false))
      this.publish('idle', 'none')

      return
    }
    if (job.expand !== undefined)
      return job.place && !job.agreed && sameSummary(request, observed, job.expand)
        ? this.dispatch(job, { ...observed, expand: true, held: true }, signal)
        : this.failJob(job, 'target_changed')
    if (initial.lock === null) {
      const question = this.deps.question?.(initial.intent, initial.aim, job.agreed)

      if (!question) return this.dispatch(job, observed, signal)
      // The bar only asks while nothing else is shown on it.
      this.publish('idle', 'none')
      const yes = await question(AbortSignal.any([signal, job.over.signal]))

      if (job.done || signal.aborted) return
      if (yes === 'changed') return this.failJob(job, 'target_changed')
      if (yes) return this.reobserved(job, initial, signal)
      this.finishInterrupted(job)
      this.publish('idle', 'none')

      return
    }
    if (this.deps.atLock) {
      const either = AbortSignal.any([signal, job.over.signal])

      this.publish('idle', 'none')
      const how = await this.deps.atLock(
        initial.lock ?? null,
        initial.intent,
        either,
        job.agreed,
        initial.aim,
      )

      if (job.done || signal.aborted) return
      if (how === 'go') return this.reobserved(job, initial, signal)
      if (how === 'changed') return this.failJob(job, 'target_changed')
      if (how === 'left') job.onLocked?.()
      if (how === 'cancelled') this.finishInterrupted(job)
      else this.complete(job, this.actionFailure(job.intent, 'policy_denied', false))
      this.publish('idle', 'none')

      return
    }
    const challenge = this.slot.issue(initial.intent, initial.redactedSummary, initial.lock)
    const answer = new Promise<ReturnType<typeof this.slot.respond>>((wake) => {
      this.approval = { challenge, initial, wake }
    })

    this.approvalTimer = this.setTimer(
      () => {
        if (this.approval?.challenge.ticketId !== challenge.ticketId) return
        if (this.state?.state === 'awaiting_approval') this.approval.wake('approval_expired')
        // Approved, and its executor is still getting ready: only a pause cuts that.
        else this.pause('approvalExpired')
      },
      Math.max(0, challenge.expiresAt - this.now()),
    )
    this.publish(
      'awaiting_approval',
      'approval',
      {
        approval: challenge,
        overlay: initial.intent.target,
      },
      initial.geometryExpiresAt,
    )
    const decision = await answer

    if (job.done || signal.aborted) return
    if (decision === 'approval_expired') {
      // Nobody answered: only this step ends, with nothing sent. Other work goes on, until nobody
      // answers again: then it waits for the person instead of asking on and on.
      this.failJob(job, decision)
      if (++this.unanswered === MAX_UNANSWERED) this.pause('approvalExpired')

      return
    }
    if (decision !== 'reobserve') return
    await this.reobserved(job, initial, signal, challenge.ticketId)
  }

  /** Time passed since the control was found, so it is found again right before the write. */
  private async reobserved(
    job: Job,
    initial: Observation,
    signal: AbortSignal,
    ticketId?: string,
  ): Promise<void> {
    const reobserveGate = this.admit(initial.intent)

    if (reobserveGate.kind !== 'allowed') return this.failJob(job, gateError(reobserveGate))
    if (job.done || signal.aborted) return
    const fresh = await this.deps.observe(initial.intent, signal)

    if (job.done || signal.aborted) return
    if (
      !fresh ||
      !isFreshGeometry(fresh.geometryExpiresAt, this.monotonicNow()) ||
      (job.place !== undefined && fresh.place?.() !== job.place) ||
      job.moved?.(fresh.tab?.()) ||
      !sameIntent(initial.intent, fresh.intent) ||
      fresh.identity !== initial.identity ||
      aimKey(fresh.aim) !== aimKey(initial.aim) ||
      (initial.intent.browser === null &&
        (!fresh.elementToken || fresh.elementToken === initial.elementToken))
    )
      return this.failJob(job, 'target_changed')
    const freshGate = this.admit(fresh.intent)

    if (freshGate.kind !== 'allowed') return this.failJob(job, gateError(freshGate))
    await this.dispatch(job, fresh, signal, ticketId)
  }

  private async dispatch(
    job: Job,
    observed: Observation,
    signal: AbortSignal,
    ticketId?: string,
  ): Promise<void> {
    const { action, target } = observed.intent
    const observing = action === 'get_browser_state'
    const fresh = () => isFreshGeometry(observed.geometryExpiresAt, this.monotonicNow())

    if (!fresh()) return this.failJob(job, 'target_changed')
    if (!observing)
      this.publish('acting', 'preparing', { action, overlay: target }, observed.geometryExpiresAt)
    if (signal.aborted || job.done) return
    const review = () => this.deps.reviewAction?.(observed.intent, signal)
    const gate = this.admit(observed.intent, await review())

    if (signal.aborted || job.done) return
    if (gate.kind !== 'allowed') return this.failJob(job, gateError(gate))
    let rejection: SkybergaErrorCode | undefined
    const { draft, held } = job
    const bound = { ...observed, ...(draft && { draft }), ...(held && { held }) }
    const stopped = () => signal.aborted || job.done || job.dispatched || rejection !== undefined
    const allowed = (checked?: CuaGateResult) => {
      if (stopped()) return false
      const currentGate = this.admit(observed.intent, checked)

      if (currentGate.kind !== 'allowed') rejection = gateError(currentGate)
      else if (!fresh()) rejection = 'target_changed'
      else if (!observing && this.sharedInput.active()) {
        job.shared = true
        rejection = 'busy_human'
      }

      return !stopped()
    }
    const answer = await this.deps.dispatch(bound, signal, async (stillReady) => {
      if (stopped() || !allowed(await review())) return false
      if (!observing)
        this.publish(
          'acting',
          'dispatching',
          { action, overlay: target },
          observed.geometryExpiresAt,
        )
      const checked = stopped() ? undefined : await review()

      if (stopped() || !allowed(checked)) return false
      const still = job.place === undefined || (await observed.still?.(signal, job.moved)) !== false

      if (!allowed(checked) || !still || job.moved?.(observed.tab?.())) {
        rejection ??= 'target_changed'

        return false
      }
      if (stillReady?.() === false || !fresh() || stopped()) return false
      if (ticketId) {
        const consumed = this.slot.consume(ticketId, observed.intent)

        if (consumed !== 'approved') {
          rejection = consumed

          return false
        }
        this.clearApproval()
      }
      job.dispatched = true
      this.deps.onActionDispatched?.(observed.intent)

      return true
    })

    if (signal.aborted || job.done) return
    if (!job.dispatched)
      return this.failJob(job, rejection ?? (fresh() ? 'driver_error' : 'target_changed'))
    if (answer === 'not_dispatched') {
      // The executor looked again, did not find the control as it was and wrote nothing.
      const result = this.actionFailure(job.intent, 'target_changed', false)

      return this.endUncertain(job, result, 'target_changed')
    }
    let verification = typeof answer === 'string' ? answer : answer.verification
    let evidence = typeof answer === 'object' && !observing ? answer.evidence : {}

    // The executor finished and answered; only what the step changed is still unknown.
    if (verification === 'unknown' && evidence.via && !observed.expand && this.deps.confirm) {
      const seen = await this.deps.confirm(observed, signal).catch(() => null)

      if (signal.aborted || job.done) return
      if (seen) {
        verification = 'verified'
        evidence = { ...evidence, verified: true, observedSummary: seen }
      }
    }

    if (verification !== 'verified') {
      const result = {
        ...this.resultFields(job.intent),
        ...evidence,
        status: 'failed',
        verification: verification === 'mismatch' ? 'mismatch' : 'unknown',
        uncertainExecution: true,
        error: 'verification_failed',
      } as const
      const validated = isActionResultFor(job.intent, result)

      return this.endUncertain(
        job,
        validated ? result : this.actionFailure(job.intent, 'verification_failed', true),
        'verification_failed',
        validated ? evidence : {},
      )
    }
    if (!observing)
      this.publish('acting', 'verifying', { action, overlay: target }, observed.geometryExpiresAt)
    if (signal.aborted || job.done) return
    const result = { ...this.verified(job), ...evidence }

    if (!isActionResultFor(job.intent, result))
      return this.endUncertain(
        job,
        this.actionFailure(job.intent, 'verification_failed', true),
        'verification_failed',
      )
    this.complete(job, result)
    this.publish(
      observing ? 'observing' : 'idle',
      observing ? 'highlighting' : 'none',
      observing ? { overlay: target } : evidence,
      observed.geometryExpiresAt,
    )
  }

  /** A step that failed ends alone. The session keeps its generation, so the next one can run. */
  private endFailed(
    job: Job,
    result: ActionResult,
    error: SkybergaErrorCode,
    evidence: ActionEvidence = {},
  ): void {
    this.slot.revoke()
    this.clearApproval()
    this.complete(job, result)
    // Steps already waiting were planned on the screen before this failure.
    for (const queued of this.queue.splice(0)) this.finishInterrupted(queued)
    // The person's own key or click is no fault: the session is ready for the next step.
    // Nor is a screen that moved on before anything was written: who asked looks again and goes on.
    if (
      job.shared ||
      (!result.uncertainExecution &&
        (error === 'target_changed' || (job.retried && MAY_RECOVER.has(error)))) ||
      (error === 'verification_failed' && job.goesOn)
    )
      this.publish('idle', 'none')
    else this.publish('error', 'none', { error, ...evidence })
  }

  /** Work gave up after trying again: the panel says once what was missing. */
  gaveUp(grant: SkybergaGrant, error: SkybergaErrorCode): void {
    if (this.current(grant) && !this.active && this.state?.state === 'idle')
      this.publish('error', 'none', { error })
  }

  /** The same work is looking again: what it said was missing may still be found. */
  triesAgain(grant: SkybergaGrant): void {
    if (this.current(grant) && !this.active && !this.cleanupFailed && this.state?.state === 'error')
      this.publish('idle', 'none')
  }

  /** The write left this process, so its executor must be gone before another step runs. */
  private async endUncertain(
    job: Job,
    result: ActionResult,
    error: SkybergaErrorCode,
    evidence: ActionEvidence = {},
  ): Promise<void> {
    const released = await (this.deps.settle?.().catch(() => false) ?? true)

    if (job.done) return
    // The guard's event may come after the executor is gone, but always before `settle` answers.
    if (released && job.shared)
      return this.endFailed(job, this.actionFailure(job.intent, 'busy_human', true), 'busy_human')
    if (released) return this.endFailed(job, result, error, evidence)
    this.complete(job, result)
    this.cleanupFailed = true
    this.pause('tapLost')
  }

  private failJob(job: Job, error: SkybergaErrorCode): void {
    // A server one version behind rejects a code it does not know, so only the panel gets the others.
    const reported = error.startsWith('target_') ? 'target_changed' : error

    const result = this.actionFailure(job.intent, reported, false)

    this.endFailed(job, result, error)
  }

  private resultFields(intent: ActionIntent) {
    return {
      sessionId: intent.grant.sessionId,
      generation: intent.grant.generation,
      requestId: intent.requestId,
      action: intent.action,
    }
  }

  private verified(job: Job): ActionResult {
    return {
      ...this.resultFields(job.intent),
      status: 'completed',
      verification: 'verified',
      uncertainExecution: false,
    }
  }

  private actionFailure(
    intent: ActionIntent,
    error: SkybergaErrorCode,
    dispatched: boolean,
  ): ActionResult {
    const base = { ...this.resultFields(intent), status: 'failed' as const, error }

    return dispatched
      ? { ...base, verification: 'unknown', uncertainExecution: true }
      : { ...base, verification: 'not_dispatched', uncertainExecution: false }
  }

  private finishInterrupted(job: Job): void {
    const base = {
      ...this.resultFields(job.intent),
      status: 'cancelled' as const,
      error: 'cancelled' as const,
    }

    this.complete(
      job,
      job.dispatched
        ? { ...base, verification: 'unknown', uncertainExecution: true }
        : { ...base, verification: 'not_dispatched', uncertainExecution: false },
    )
  }

  private complete(job: Job, result: ActionResult): void {
    if (job.done) return
    job.done = true
    job.over.abort()
    if (result.uncertainExecution) this.summary.uncertain++
    else if (result.status === 'cancelled') this.summary.cancelled++
    else if (result.status === 'completed' && job.intent.action !== 'show') this.summary.completed++
    job.finish(result)
  }
}
