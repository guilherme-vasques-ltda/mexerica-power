// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 405] -- Keep the transport handshake, heartbeat, and guard lifecycle in one owner. */
import { spawn } from 'node:child_process'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { isAbsolute } from 'node:path'

import { isGuardEvent } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { GuardEvent, SessionSnapshot } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { createPersonPress } from './person-press.ts'
import { readPointing, sameScope } from './pointing-wire.ts'

import type { HudInputScope } from './hud-window.ts'
import type { Gesture, PointAim, Scope } from './pointing-wire.ts'
import type { GuardHealth } from './safety-gate.ts'
import type { PauseReason, SkybergaSessionController } from './session-controller.ts'

/** The window an executor writes in. The person's own key or click there cuts it. */
export type InputTarget = { windowId: number; appPid: number }
type MotionReason = 'mouse' | 'keyboard' | 'pointing'
type Chord = readonly ('control' | 'shift' | 'command' | 'option')[]
type Pipe = Pick<ChildProcessWithoutNullStreams, 'stdin' | 'stdout'> & {
  once: (event: 'error' | 'exit', listener: () => void) => unknown
}

export type InputGuardOptions = {
  onHealthChange?: () => void
  onEvent: (event: GuardEvent, reason?: MotionReason) => void
  onPointing: (gesture: Gesture, scope: Scope, aim?: PointAim) => void
  /** The person opened the session: their physical input is theirs to share, not a takeover. */
  personStarted?: () => boolean
  /** With Live off and nothing under way, the helper of the Mac looks less often. */
  liveOn?: () => boolean
}

const noScope = { sessionId: 'skyberga-inactive', generation: 0 }
const unavailable = (): GuardHealth => ({ tapActive: false, secureInput: false, human: false })
const bytesLimit = 8192

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export class InputGuard {
  /** What the person pressed on the panel, to tell their click from a simulated one. */
  readonly press = createPersonPress()
  private readonly pipe: Pipe
  private readonly options: InputGuardOptions
  private heartbeat: ReturnType<typeof setInterval> | undefined
  private readonly replies = new Map<number, (ok: boolean) => void>()
  private buffer = ''
  private healthState: GuardHealth = unavailable()
  private scope: Scope = noScope
  private nextId = 0
  private failed = false
  /** How long an answer may take. The first start of the helper can be slow. */
  private patience = 10_000
  private termination: Promise<boolean> | null = null

  constructor(pipe: Pipe, options: InputGuardOptions) {
    this.pipe = pipe
    this.options = options
    // Only the helper of the Mac rests: the others may count on it all the time.
    if (process.platform !== 'darwin') this.beat(() => true)
    pipe.stdout.setEncoding('utf8').on('data', (data: string) => this.read(data))
    pipe.stdout.once('end', () => this.fault())
    pipe.stdout.once('error', () => this.fault())
    pipe.stdin.once('error', () => this.fault())
    pipe.once('error', () => this.fault())
    pipe.once('exit', () => this.fault())
  }

  /** Tells the helper that main is alive, for as long as something counts on it. */
  private beat(needed: () => boolean): void {
    clearInterval(this.heartbeat)
    const beating = setInterval(() => {
      if (needed()) this.send({ op: 'heartbeat' })
      else clearInterval(beating)
    }, 150)

    beating.unref()
    this.heartbeat = beating
  }

  isAvailable(): boolean {
    return !this.failed
  }

  giveBackX11 = () => this.send({ op: 'giveBack', ...this.scope })
  health(): GuardHealth {
    return { ...this.healthState }
  }

  blockingReason(): PauseReason | null {
    if (this.healthState.secureInput) return 'secureInput'
    if (!this.healthState.tapActive) return 'tapLost'

    return this.healthState.human ? 'takeover' : null
  }

  update(snapshot: SessionSnapshot): void {
    this.press.about(snapshot.approval?.ticketId ?? null)
    this.scope = { sessionId: snapshot.sessionId, generation: snapshot.generation }
    this.send({
      op: 'scope',
      ...this.scope,
      phase: snapshot.state,
      personStarted: this.options.personStarted?.() === true,
      ...(this.options.liveOn && { live: this.options.liveOn() }),
    })
  }

  /** Live goes on or off. On, whether it may see and hear, by a new look at the keyboard. */
  async live(on: boolean): Promise<boolean> {
    // Only the helper of the Mac rests: the others do not know the command.
    const answered = process.platform !== 'darwin' || (await this.request({ op: 'live', on }))

    // The click that starts Live is the person's own, so a hand on the mouse does not count.
    return answered && this.healthState.tapActive && !this.healthState.secureInput
  }

  async pageWriteCheck(
    scope: Scope,
    signal: AbortSignal,
    platform = process.platform,
  ): Promise<boolean> {
    if (platform !== 'darwin') return false
    const current = () => !signal.aborted && !this.failed && sameScope(scope, this.scope)

    if (!current() || !(await this.request({ op: 'pageWriteCheck', ...scope }))) return false

    return current() && !this.blockingReason()
  }

  setChord(modifiers: Chord): boolean {
    if (
      modifiers.length === 0 ||
      modifiers.length > 4 ||
      new Set(modifiers).size !== modifiers.length ||
      modifiers.some((part) => !['control', 'shift', 'command', 'option'].includes(part))
    )
      return false

    return this.send({ op: 'chord', modifiers })
  }

  aim(): Promise<boolean> {
    return this.request({ op: 'aim', ...this.scope })
  }

  setHud(scope: HudInputScope): boolean {
    return this.send({ op: 'hud', hud: scope })
  }

  /** Whether a step of Skyberga just took the keyboard from the panel, and not the person. */
  tookKeyboard(): Promise<boolean> {
    return this.request({ op: 'tookKeyboard', ...this.scope })
  }

  hudAt(x: number, y: number): Promise<boolean> {
    return this.request({ op: 'hudAt', ...this.scope, x, y })
  }

  /** Arm the watchdog with the OS PID of the main process's real, direct child before any input. */
  disarm(scope: Scope, pid: number | undefined, eventTag?: number): Promise<boolean> {
    return sameScope(scope, this.scope)
      ? this.request({ op: 'disarm', ...scope, pid, eventTag })
      : Promise.resolve(false)
  }

  async arm(
    scope: Scope,
    child: Pick<ChildProcessWithoutNullStreams, 'pid' | 'exitCode' | 'signalCode'>,
    eventTag?: number,
    protectedPaste = false,
    target?: InputTarget,
  ): Promise<boolean> {
    if (
      !sameScope(scope, this.scope) ||
      this.blockingReason() ||
      !child.pid ||
      !Number.isSafeInteger(child.pid) ||
      child.pid <= 1 ||
      child.exitCode !== null ||
      child.signalCode !== null
    )
      return false
    // The helper stops what is being done when main goes silent.
    if (process.platform === 'darwin')
      this.beat(() => child.exitCode === null && child.signalCode === null)
    const accepted = await this.request({
      op: 'arm',
      ...scope,
      pid: child.pid,
      eventTag,
      protectedPaste,
      ...(target && { targetWindow: target.windowId, targetPid: target.appPid }),
    })

    return (
      accepted &&
      !this.failed &&
      sameScope(scope, this.scope) &&
      !this.blockingReason() &&
      child.exitCode === null &&
      child.signalCode === null
    )
  }

  interrupt(): Promise<boolean> {
    if (this.termination) return this.termination
    this.termination = this.request({ op: 'revoke' }).finally(() => {
      this.termination = null
    })

    return this.termination
  }

  recover(): Promise<boolean> {
    return this.request({ op: 'recover' })
  }

  close(): void {
    this.fault()
  }

  private send(message: Record<string, unknown>): boolean {
    if (this.failed) return false
    if (
      !this.pipe.stdin.writable ||
      this.pipe.stdin.destroyed ||
      this.pipe.stdin.writableLength > bytesLimit
    ) {
      this.fault()

      return false
    }
    try {
      this.pipe.stdin.write(JSON.stringify(message) + '\n')

      return true
    } catch {
      this.fault()

      return false
    }
  }

  private request(message: Record<string, unknown>): Promise<boolean> {
    if (this.failed || this.replies.size >= 16) return Promise.resolve(false)
    const id = ++this.nextId

    return new Promise((resolve) => {
      const timer = setTimeout(() => this.fault(), this.patience)

      timer.unref()
      this.replies.set(id, (ok) => {
        clearTimeout(timer)
        this.replies.delete(id)
        resolve(ok)
      })
      this.send({ ...message, id })
    })
  }

  private fault(): void {
    if (this.failed) return
    this.failed = true
    this.healthState = unavailable()
    clearInterval(this.heartbeat)
    for (const resolve of this.replies.values()) resolve(false)
    this.pipe.stdin.end()
    this.options.onEvent({
      ...this.scope,
      type: 'tapLost',
      source: 'watchdog',
      timestamp: Date.now(),
    })
  }

  private read(chunk: string): void {
    this.buffer += chunk
    let at = this.buffer.indexOf('\n')

    while (at >= 0 && !this.failed) {
      const line = this.buffer.slice(0, at)

      this.buffer = this.buffer.slice(at + 1)
      if (line.length > bytesLimit) return this.fault()
      let message: unknown

      try {
        message = JSON.parse(line)
      } catch {
        return this.fault()
      }
      this.handle(message)
      at = this.buffer.indexOf('\n')
    }
    if (this.buffer.length > bytesLimit) this.fault()
  }

  private handle(message: unknown): void {
    if (!record(message)) return this.fault()
    switch (message.kind) {
      case 'health':
        if (
          typeof message.tapActive !== 'boolean' ||
          typeof message.secureInput !== 'boolean' ||
          typeof message.human !== 'boolean'
        )
          return this.fault()
        this.patience = 2_500
        this.healthState = {
          tapActive: message.tapActive,
          secureInput: message.secureInput,
          human: message.human,
        }
        this.options.onHealthChange?.()
        break
      case 'event':
        if (!isGuardEvent(message.event)) return this.fault()
        if (!sameScope(this.scope, message.event)) return
        if (message.event.type === 'tapLost') this.healthState.tapActive = false
        if (message.event.type === 'secureInput') this.healthState.secureInput = true
        if (
          message.reason !== undefined &&
          message.reason !== 'mouse' &&
          message.reason !== 'keyboard' &&
          message.reason !== 'pointing'
        )
          return this.fault()
        this.options.onEvent(message.event, message.reason)
        break
      case 'gesture': {
        const point = readPointing(message, this.scope)

        if (!point) this.fault()
        else if (point.current) this.options.onPointing(point.gesture, this.scope, point.aim)
        break
      }
      case 'press':
        if (sameScope(this.scope, message as Scope)) this.press.seen()
        break
      case 'ack':
        if (typeof message.id !== 'number' || typeof message.ok !== 'boolean') return this.fault()
        this.replies.get(message.id)?.(message.ok)
        break
      default:
        this.fault()
    }
  }
}

export function startSkybergaInputGuard(
  executable: string,
  releaseHelper: string,
  options: InputGuardOptions,
): InputGuard {
  if (!isAbsolute(executable) || !isAbsolute(releaseHelper))
    throw new Error('Skyberga guard needs bundled native helpers')

  return new InputGuard(spawn(executable, [releaseHelper], { stdio: 'pipe' }), options)
}

/** Glue for the isolated main registration. The generation stays guarded during resume. */
export function bindSkybergaInputGuard(
  controller: SkybergaSessionController,
  launch: (options: InputGuardOptions) => InputGuard,
  onPointing: InputGuardOptions['onPointing'] = (gesture) => {
    if (gesture === 'begin') controller.beginPointing()
    else void controller.capturePointing({ endOnFailure: true })
  },
) {
  const guard = launch({
    onHealthChange: () => controller.refreshResumeAvailability(),
    onEvent: (event, reason) => controller.handleGuardEvent(event, reason),
    personStarted: () => controller.personStarted(),
    onPointing,
  })
  const off = controller.subscribe((snapshot) => guard.update(snapshot))

  return {
    guard,
    dispose: () => {
      off()
      guard.close()
    },
  }
}

/** The transport is bound to the same direct child that the watchdog attests. */
export async function dispatchWithInputGuard<T>(
  guard: InputGuard,
  scope: Scope,
  child: Pick<ChildProcessWithoutNullStreams, 'pid' | 'exitCode' | 'signalCode'>,
  signal: AbortSignal,
  dispatch: () => Promise<T>,
  eventTag?: number,
  target?: InputTarget,
): Promise<T | 'not_dispatched'> {
  if (signal.aborted || !(await guard.arm(scope, child, eventTag, false, target)) || signal.aborted)
    return 'not_dispatched'

  return dispatch()
}
