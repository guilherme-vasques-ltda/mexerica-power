// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 693] -- Keep interruption and input cleanup under one executor owner. */
import {
  isActionIntent,
  isExecutionMode,
  isPointPasteFacts,
  isSkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import { createRequire } from 'node:module'
import { cuaInputCleanup } from '../../local-runtime/cua-input-cleanup.ts'
import {
  chromePageDispatch,
  dispatchObservedPageClick,
  traceActionDispatch,
} from './chrome-page-dispatch.ts'
import type { MarkPageClick } from './chrome-page-dispatch.ts'

import { bindSkybergaInputGuard, dispatchWithInputGuard } from './input-guard.ts'
import { isPutBack, isWindowInput, keyOf } from './live-keys.ts'
import { unreadName } from './step-name.ts'
import { isLegacyRequest, SafetyGate } from './safety-gate.ts'
import { SkybergaSessionController } from './session-controller.ts'
import { tabOf } from './step-tab.ts'
import type { InputTarget } from './step-tab.ts'

import type { CuaGateResult, SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { CuaInputCleanup, ReleaseCuaInput } from '../../local-runtime/cua-input-cleanup.ts'
import type { InputGuard, InputGuardOptions } from './input-guard.ts'
import type { PointWindow } from './point-reply.ts'
import type { PutBackInput, WindowInput } from './live-keys.ts'
import type { QuickInputOutcome } from './quick-input.ts'
import type { SafetyDependencies, LegacyRequest, Surface } from './safety-gate.ts'
import type { DriverResult, Observation, SessionDependencies } from './session-controller.ts'
import type { ChildProcess } from 'node:child_process'

type Child = Pick<ChildProcess, 'pid' | 'exitCode' | 'signalCode' | 'kill' | 'once'>
type Dispatch = {
  child: Child
  eventTag?: number
  send: () => Promise<DriverResult>
  canWrite?: () => boolean
  /** Retire an owned transport when a prepared write was never sent. */
  discard: () => void
}
type Options = Omit<
  SessionDependencies,
  | 'blockingReason'
  | 'cleanupBlocked'
  | 'actionGate'
  | 'reviewAction'
  | 'captureGate'
  | 'dispatch'
  | 'interrupt'
  | 'settle'
  | 'recover'
> &
  Omit<SafetyDependencies, 'enabled' | 'currentGrant' | 'health'> & {
    /** Server transport and native guard are supplied by main, never by the HUD. */
    connected: () => boolean
    /** Current backend-confirmed grant, cached only for this exact generation and mode. */
    grantAllowed: (grant: SkybergaGrant) => boolean
    deferGuard?: boolean
    /** What the pointing gestures do. Left out, holding and letting go takes what is under it. */
    onPointing?: InputGuardOptions['onPointing']
    /** The window in front for seeing only; acting keeps `surface`. Defaults to `surface`. */
    sightSurface?: SafetyDependencies['surface']
    /** This computer lets Skyberga open apps. Told apart from a desk with no window. */
    openAllowed?: () => boolean
    launchGuard: (options: InputGuardOptions) => InputGuard
    /** The Onda A native release hook. The main process can invoke it without the watchdog. */
    releaseInputOnInterrupt: ReleaseCuaInput
    inputCleanup?: CuaInputCleanup
    interruptBrowser?: () => Promise<boolean>
    /** Prepare the driver RPC locally. The returned closure does the actual write. */
    prepareProtectedPaste?: (
      text: string,
      target: import('./point-reply.ts').PointWindow,
      signal: AbortSignal,
    ) => Promise<Dispatch | null> | Dispatch | null
    prepareDispatch: (observation: Observation, signal: AbortSignal) => Promise<Dispatch | null>
    markPageClick?: MarkPageClick
    /** Prepare one closed Quick input for the admitted front window. The closure does the write. */
    prepareQuickInput?: (
      input: WindowInput | PutBackInput,
      target: PointWindow,
      signal: AbortSignal,
    ) => Promise<Dispatch | null> | Dispatch | null
  }

const denied = { kind: 'policy_denied', status: 403 } as const
const offline = { kind: 'comm_error' } as const
const busy = { kind: 'busy_human', status: 409 } as const

/** Dedicated runtime per desktop. Instantiate only after the backend advertises the feature. */
export function createSkybergaRuntime(options: Options) {
  let guard: InputGuard | undefined
  let disposed = false
  let disconnected = false
  const connected = () => !disposed && !disconnected && options.connected()
  let binding: ReturnType<typeof bindSkybergaInputGuard> | undefined
  let activeExecutor: { child: Child; step?: Dispatch } | undefined
  const pageDispatch = chromePageDispatch()
  const occupied = () => Boolean(activeExecutor) || pageDispatch.busy()
  const inputCleanup = options.inputCleanup ?? cuaInputCleanup
  const stoppedExecutors = new WeakMap<Child, Promise<boolean>>()
  const surfaceReads = new Set<string>()
  const turnKey = (grant: SkybergaGrant, turnId: string) =>
    JSON.stringify([grant.deviceId, grant.userId, grant.conversationId, turnId])
  const validTurn = (turnId: unknown) =>
    typeof turnId === 'string' && /^[a-zA-Z0-9._:-]{1,128}$/.test(turnId)
  const gateDeps: SafetyDependencies = {
    enabled: options.enabled,
    currentGrant: () => controller.grant(),
    health: () => guard?.health() ?? { tapActive: false, secureInput: false, human: false },
    surface: options.surface,
    probe: options.probe,
    mandatoryApps: options.mandatoryApps,
    userForbiddenApps: options.userForbiddenApps,
    browserAllowed: options.browserAllowed,
    browserPage: options.browserPage,
    hadSurfaceRead: (grant, turnId) =>
      surfaceReads.has(turnKey(grant, turnId)) || options.hadSurfaceRead(grant, turnId),
    consumeExecApproval: options.consumeExecApproval,
  }
  const gate = new SafetyGate(gateDeps)
  // Same rules as `gate`, but only to see: it admits no action.
  const sightGate = options.sightSurface
    ? new SafetyGate({ ...gateDeps, surface: options.sightSurface })
    : gate

  function stopExecutor(child: Child): Promise<boolean> {
    const stopping = stoppedExecutors.get(child)

    if (stopping) return stopping
    const release = inputCleanup.begin(options.releaseInputOnInterrupt)
    let timeout: ReturnType<typeof setTimeout>
    const result = new Promise<boolean>((resolve) => {
      const reaped = () => {
        if (activeExecutor?.child === child) activeExecutor = undefined
        void release().then(resolve, () => resolve(false))
      }

      timeout = setTimeout(() => resolve(false), 2_500)
      timeout.unref()
      if (child.exitCode !== null || child.signalCode !== null) {
        reaped()

        return
      }
      child.once('exit', reaped)
      try {
        child.kill('SIGKILL')
      } catch {
        // Keep the input lock until this owned child actually exits.
      }
    }).finally(() => clearTimeout(timeout))

    stoppedExecutors.set(child, result)

    return result
  }

  async function interruptDriver(): Promise<boolean> {
    const executor = activeExecutor

    if (executor && !guard?.isAvailable()) return stopExecutor(executor.child)
    const stopped = (await guard?.interrupt()) ?? false

    if (stopped && activeExecutor === executor) activeExecutor = undefined

    return !stopped && executor ? stopExecutor(executor.child) : stopped
  }

  /** Without the browser: a step that could not be confirmed keeps the page it was working on. */
  const settle = () =>
    pageDispatch.busy()
      ? pageDispatch.interrupt()
      : activeExecutor?.step
        ? interruptDriver()
        : Promise.resolve(true)

  async function interrupt(): Promise<boolean> {
    const driver = interruptDriver()
    const browser = options.interruptBrowser?.() ?? Promise.resolve(true)
    const results = await Promise.allSettled([driver, browser, pageDispatch.interrupt()])

    return results.every((result) => result.status === 'fulfilled' && result.value)
  }

  function launchGuard(): InputGuard {
    binding?.dispose()
    binding = bindSkybergaInputGuard(controller, options.launchGuard, options.onPointing)
    guard = binding.guard
    const grant = controller.grant()
    const snapshot = grant && controller.snapshot(grant)

    if (snapshot) guard.update(snapshot)

    return guard
  }

  async function recover(signal: AbortSignal): Promise<boolean> {
    if (!(await inputCleanup.recover()) || signal.aborted || !connected()) return false
    if (pageDispatch.busy() && !(await pageDispatch.interrupt())) return false

    if (options.interruptBrowser && !(await options.interruptBrowser())) return false
    if (signal.aborted) return false

    return (guard?.isAvailable() ? guard : launchGuard()).recover()
  }

  function checkCapture(grant: SkybergaGrant, seen?: Surface | null, behind = false) {
    if (!connected() || inputCleanup.blocked) return offline

    return options.grantAllowed(grant) ? gate.capture(grant, seen, behind) : denied
  }

  /** Whether what the browser asks over its page may be read and answered. */
  function checkPrompt(grant: SkybergaGrant, site?: string): CuaGateResult {
    if (!connected() || inputCleanup.blocked) return offline

    return options.grantAllowed(grant) ? gate.prompt(grant, site) : denied
  }

  /** Whether an app or a site may be opened now, with or without a window in front. */
  function checkOpen(grant: SkybergaGrant): CuaGateResult {
    if (!connected() || inputCleanup.blocked) return offline

    return options.openAllowed?.() !== false && options.grantAllowed(grant)
      ? gate.open(grant)
      : denied
  }

  /**
   * Whether Live may look at the window in front. Never admits an action. `seen` is that window
   * when the caller already has it, so that asking does not hold the process.
   */
  function checkSight(grant: SkybergaGrant, seen?: Surface | null) {
    if (!connected() || inputCleanup.blocked) return offline

    return options.grantAllowed(grant) ? sightGate.capture(grant, seen) : denied
  }

  /** Something other than the window in front keeps Live from seeing, so it never just waits. */
  const sightBlocked = (grant: SkybergaGrant) =>
    !connected() || inputCleanup.blocked || !options.enabled() || !options.grantAllowed(grant)
  const reviewAction: NonNullable<SessionDependencies['reviewAction']> = async (intent, signal) => {
    if (!isActionIntent(intent) || sightBlocked(intent.grant)) return denied
    const admission = await gate.review(intent, signal)

    return signal.aborted || sightBlocked(intent.grant) ? denied : admission
  }

  const controller: SkybergaSessionController = new SkybergaSessionController({
    enabled: options.enabled,
    cleanupBlocked: () => inputCleanup.blocked,
    blockingReason: () => {
      if (!connected()) return 'disconnected'

      return guard ? guard.blockingReason() : 'tapLost'
    },
    reviewAction: options.probe ? reviewAction : undefined,
    actionGate: (intent) => {
      if (!connected() || inputCleanup.blocked) return offline

      return options.grantAllowed(intent.grant) ? gate.action(intent) : denied
    },
    onActionDispatched: (intent) => gate.typedLine.recordDispatched(intent),
    captureGate: checkCapture,
    resolve: options.resolve,
    observe: options.observe,
    show: options.show,
    async dispatch(observed, signal, beforeWrite) {
      const watchdog = guard
      const available = () => connected() && !inputCleanup.blocked

      if (!watchdog || signal.aborted || !available()) return 'not_dispatched'
      if (observed.pageClick)
        return dispatchObservedPageClick(
          pageDispatch,
          observed,
          watchdog,
          {
            mark: options.markPageClick,
            beforeWrite,
            allowed: () =>
              !activeExecutor &&
              watchdog === guard &&
              available() &&
              options.grantAllowed(observed.intent.grant),
          },
          signal,
        )
      if (pageDispatch.busy()) return 'not_dispatched'
      const pending = await options.prepareDispatch(observed, signal)

      if (!pending) return 'not_dispatched'
      if (signal.aborted || watchdog !== guard || !watchdog.isAvailable() || occupied()) {
        pending.discard()

        return 'not_dispatched'
      }
      activeExecutor = { child: pending.child, step: pending }
      let sent = false
      // A receipt means the executor finished and released its input, whatever it could confirm.
      let finished = false

      try {
        const result = await dispatchWithInputGuard(
          watchdog,
          observed.intent.grant,
          pending.child,
          signal,
          async () => {
            if (
              !connected() ||
              pending.canWrite?.() === false ||
              !(await beforeWrite(pending.canWrite)) ||
              signal.aborted
            )
              return 'not_dispatched' as const
            sent = true
            traceActionDispatch('desktop')

            return pending.send()
          },
          pending.eventTag,
          // The isolated browser outlives its steps, so a click in it never ends its process.
          observed.intent.browser ? undefined : observed.intent.target,
        )

        finished =
          result === 'verified' || result === 'not_dispatched' || typeof result === 'object'
        // The browser stays open between steps: left armed, no other executor could be armed.
        if (!sent || finished) {
          if (
            !(await watchdog.disarm(observed.intent.grant, pending.child.pid, pending.eventTag))
          ) {
            if (sent && pending.eventTag !== undefined) {
              finished = false

              return 'unknown'
            }
          }
        }

        return result
      } finally {
        // Keep the child reachable if a sent request throws or has an uncertain outcome.
        if (activeExecutor?.step === pending && (!sent || finished)) activeExecutor = undefined
        if (!sent || (finished && pending.eventTag !== undefined)) pending.discard()
      }
    },
    interrupt,
    settle,
    confirm: options.confirm,
    recover,
    generationChanged: options.generationChanged,
    capturePointing: options.capturePointing,
    previewLost: options.previewLost,
    confirmCrop: options.confirmCrop,
    look: options.look,
    pointPinCapture: options.pointPinCapture,
    pointReplyActions: {
      copy:
        options.pointReplyActions?.copy ??
        ((text) =>
          (
            createRequire(import.meta.url)('electron') as typeof import('electron')
          ).clipboard.writeText(text)),
      openConversation: options.pointReplyActions?.openConversation,
      preparePaste: options.prepareProtectedPaste
        ? async (text, target, signal) => {
            const watchdog = guard
            const grant = controller.grant()

            if (!watchdog || !grant || grant.mode !== 'act' || occupied() || signal.aborted)
              return null
            const pending = await options.prepareProtectedPaste!(text, target, signal)

            if (!pending) return null
            const eventTag = pending.eventTag

            if (eventTag === undefined || occupied() || signal.aborted) {
              pending.discard()

              return null
            }
            activeExecutor = pending
            let armed = false
            let sent = false
            let verified = false
            const discard = () => {
              if (activeExecutor !== pending) return
              void (async () => {
                if (sent && !verified) {
                  await interruptDriver()
                } else if (!armed || (await watchdog.disarm(grant, pending.child.pid, eventTag))) {
                  activeExecutor = undefined
                  pending.discard()
                } else await stopExecutor(pending.child)
              })()
            }

            armed = await watchdog.arm(grant, pending.child, eventTag, true)
            if (!armed || signal.aborted) {
              discard()

              return null
            }

            return {
              write: async () => {
                if (activeExecutor !== pending || signal.aborted || pending.canWrite?.() === false)
                  return false
                sent = true
                const result = await pending.send()

                verified =
                  typeof result === 'object' &&
                  result.verification === 'verified' &&
                  result.evidence.via === 'paste-protected'

                return verified
              },
              discard,
            }
          }
        : options.pointReplyActions?.preparePaste,
      pasteFacts: (grant, target) => {
        const live = gate.pointPasteTarget()

        if (!live) return null
        const readAdapter = options.pointReplyActions?.pasteFacts
        const adapter = readAdapter?.(grant, { ...target })

        if (
          readAdapter &&
          (!adapter ||
            typeof adapter.allowed !== 'boolean' ||
            !isPointPasteFacts({
              expectedWindow: target,
              currentWindow: adapter.currentWindow,
              targetProtected: adapter.targetProtected,
              sensitiveInput: adapter.sensitiveInput,
            }))
        )
          return null
        // Either sample can detect a window switch. Keep that identity for checkPointPaste.
        const adapterWindow = adapter?.currentWindow
        const currentWindow =
          adapterWindow &&
          (adapterWindow.windowId !== target.windowId ||
            adapterWindow.appPid !== target.appPid ||
            adapterWindow.surfaceIdentity !== target.surfaceIdentity)
            ? adapterWindow
            : live.currentWindow

        return {
          currentWindow,
          targetProtected: live.targetProtected || adapter?.targetProtected === true,
          sensitiveInput: live.sensitiveInput || adapter?.sensitiveInput === true,
          allowed:
            live.allowed &&
            connected() &&
            !inputCleanup.blocked &&
            options.grantAllowed(grant) &&
            (!readAdapter || adapter?.allowed === true),
        }
      },
    },
    decisionSettings: options.decisionSettings,
    startMode: options.startMode,
    modeChosen: options.modeChosen,
    atLock: options.atLock,
    question: options.question,
    now: options.now,
    monotonicNow: options.monotonicNow,
    setTimer: options.setTimer,
    clearTimer: options.clearTimer,
  })

  if (!options.enabled()) throw new Error('Skyberga is disabled')
  if (!options.deferGuard) launchGuard()

  // Health frames update immediately. A dead tap may send no more frames, and
  // shared cleanup can finish in another host. Retry only while paused.
  let retry: ReturnType<typeof setInterval> | undefined
  const unsubscribe = controller.subscribe((snapshot) => {
    if (snapshot.state !== 'paused_human') {
      clearInterval(retry)
      retry = undefined
    } else if (!retry) {
      retry = setInterval(() => void controller.recoverForResume(), 1000)
      retry.unref()
    }
  })

  function checkLegacy(request: LegacyRequest): CuaGateResult {
    try {
      if (!isSkybergaGrant(request.grant) || !validTurn(request.turnId) || !options.enabled())
        return denied
      if (!connected() || inputCleanup.blocked) return offline
      if (!options.grantAllowed(request.grant)) return denied
      if (!controller.acceptsLegacy(request.grant)) return busy

      return gate.legacy(request)
    } catch {
      return offline
    }
  }

  /** Whether a Live key may go to the front window, by the rules for typed text. */
  function checkKey(
    grant: SkybergaGrant,
    keys: string,
    target: PointWindow,
    seen?: Surface | null,
    behind = false,
  ): CuaGateResult {
    if (!connected() || inputCleanup.blocked) return offline

    return options.grantAllowed(grant) ? gate.key(grant, keys, target, seen, behind) : denied
  }

  /** Sends one closed Quick input with the watchdog armed for its tag, like the protected paste. */
  async function quickInput(
    grant: SkybergaGrant,
    input: WindowInput | PutBackInput,
    target: InputTarget,
    signal: AbortSignal,
  ): Promise<QuickInputOutcome> {
    const watchdog = guard
    const behind = target.behind === true && input.action === 'menu'
    /** Every rule again over a new look, which does not hold the process. */
    const allowed = async () => {
      if (signal.aborted || !isExecutionMode(grant.mode)) return false
      const seen = options.probe && (await options.probe(signal, behind ? target : undefined))
      const keys = keyOf(input)
      const look = () =>
        keys ? checkKey(grant, keys, target, seen, behind) : checkCapture(grant, seen, behind)

      return (
        !signal.aborted &&
        // A step's key asks about its tab with every look, the last one right before the key.
        !target.moved?.(tabOf(seen)) &&
        look().kind === 'allowed'
      )
    }

    const fits =
      input.action === 'put_back' ? grant.mode === 'act' && isPutBack(input) : isWindowInput(input)

    if (!options.prepareQuickInput || !watchdog || occupied() || !fits) return 'refused'
    // Every look below waits, so what may change meanwhile is read again after each one.
    if (controller.sharedInput.active() || !(await allowed())) return 'refused'
    if (controller.sharedInput.active() || occupied()) return 'refused'
    const clearPrevious = controller.clearOnNextInput()
    const keys = keyOf(input)
    const record = (certain: boolean) => keys && gate.recordKey(keys, target, certain, behind)
    const pending = await options.prepareQuickInput(input, target, signal)

    if (!pending) return 'refused'
    const eventTag = pending.eventTag

    if (eventTag === undefined || !(await allowed()) || occupied()) {
      pending.discard()

      return 'refused'
    }
    activeExecutor = pending
    let armed = false
    const release = async () => {
      if (!armed || (await watchdog.disarm(grant, pending.child.pid, eventTag))) {
        if (activeExecutor === pending) activeExecutor = undefined
        pending.discard()
      } else await stopExecutor(pending.child)
    }

    armed = await watchdog.arm(grant, pending.child, eventTag, true, target)
    if (
      !armed ||
      !(await allowed()) ||
      controller.sharedInput.active() ||
      pending.canWrite?.() === false
    ) {
      await release()

      return 'refused'
    }
    let result: DriverResult

    try {
      result = await pending.send()
    } catch (error) {
      record(false)
      throw error
    }

    if (
      typeof result === 'object' &&
      result.evidence.via &&
      (input.action === 'put_back' || !unreadName(input, result))
    ) {
      record(true)
      await release()
      clearPrevious()

      return 'sent'
    }
    if (result === 'not_dispatched') {
      await release()

      return 'refused'
    }
    record(false)
    await interruptDriver()

    return 'unknown'
  }

  return {
    controller,
    checkCapture,
    checkPrompt,
    checkOpen,
    checkSight,
    sightBlocked,
    checkKey,
    quickInput,
    reviewAction,
    checkAction(intent: unknown) {
      if (!isActionIntent(intent) || sightBlocked(intent.grant)) return denied

      return gate.action(intent)
    },
    ensureGuard() {
      if (!disposed && !guard?.isAvailable()) launchGuard()
    },
    async releaseGuard() {
      if (controller.grant()) return
      await controller.shutdown()
      if (!controller.grant() && !disposed) {
        binding?.dispose()
        binding = undefined
        guard = undefined
      }
    },
    get guard() {
      return guard!
    },
    /** Invoke for every scoped legacy route before its adapter writes or starts a process. */
    dispatchLegacy<T>(request: unknown, send: (admitted: LegacyRequest, signal: AbortSignal) => T) {
      if (!isLegacyRequest(request)) return { gate: denied }
      if (pageDispatch.busy()) return { gate: busy }
      const exact = structuredClone(request)
      const result = checkLegacy(exact)
      const signal = controller.signalFor(exact.grant)

      if (result.kind !== 'allowed') return { gate: result }
      if (!signal || signal.aborted) return { gate: busy }
      if (exact.route !== 'local_exec') surfaceReads.add(turnKey(exact.grant, exact.turnId))

      return { gate: result, value: send(exact, signal) }
    },
    submit(intent: unknown, turnId: string, only?: Parameters<typeof controller.run>[1]) {
      if (!isActionIntent(intent) || !validTurn(turnId))
        throw new TypeError('Invalid Skyberga intent or turn')
      // All logical actions can read the target before dispatch, including actions later refused.
      if (controller.signalFor(intent.grant)) surfaceReads.add(turnKey(intent.grant, turnId))

      return controller.run(intent, only)
    },
    finishTurn(grant: SkybergaGrant, turnId: string) {
      surfaceReads.delete(turnKey(grant, turnId))
    },
    disconnect: () => {
      disconnected = true
      controller.revokeOnDisconnect()
    },
    reconnect: () => {
      disconnected = false
      controller.refreshResumeAvailability()
    },
    dispose: () => {
      disposed = true
      unsubscribe()
      clearInterval(retry)
      controller.revokeOnDisconnect()
      binding?.dispose()
    },
  }
}
