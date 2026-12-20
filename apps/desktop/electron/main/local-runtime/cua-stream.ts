// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 330] -- The cut mark and the pause (MEP-1077) sit with the gate they extend. */
import { randomUUID } from 'node:crypto'
import {
  isChromeTool,
  isMacInputTool,
  reservedNativeTool,
} from '../../../src/mexerica/chrome-agent/arguments.ts'
import { brandText } from '../../../src/mexerica/brand.ts'
import { noteComputerUse } from '../../mexerica/computer-use-activity.ts'
import { cuaCallPolicy, isInputCall } from '../../mexerica/cua-policy.ts'

import { runChromeTool } from './chrome-agent-adapter.ts'
import { skybergaLocked } from '../mexerica/skyberga/entry.ts'
import { CUA_INPUT_BLOCKED, CuaHost, cuaInputCleanup, failed } from './cua-host.ts'
import { cuaDriverConfig, fitFrame } from './cua-stream-config.ts'
import { COMPUTER_USE_PAUSED, LocalExecStream } from './exec-stream.ts'

import type { ChromeBridge } from '../mexerica/chrome-agent/bridge.ts'
import type { MacPidInput } from './mac-pid-input.ts'
import type { CuaCallPolicy } from '../../mexerica/cua-policy.ts'
import type { onComputerAccessRevoked } from './computer-access.ts'
import type {
  CuaCall,
  CuaElicitation,
  CuaInputCleanup,
  CuaToolResult,
  ServerConfig,
} from './cua-host.ts'
import type { SocketEvent, SocketLike } from './tunnel-client.ts'

export {
  CUA_RESULT_MAX_CHARS,
  cuaDriverConfig,
  cuaServerConfig,
  fitFrame,
} from './cua-stream-config.ts'

export type NativeCua = { chrome?: ChromeBridge; mac?: MacPidInput }

type Listener = (event: SocketEvent) => void

const hosts = new Map<string, CuaHost>()

const PAUSED = COMPUTER_USE_PAUSED
const STOPPED =
  'The person stopped computer use after this call was sent, so nothing ran. Wait for them to turn access back on, then ask again.'

/**
 * One `local_cua` call on the device tunnel. The backend sends the call, then
 * answers each approval prompt this stream forwards; the result closes it.
 */
export class LocalCuaStream implements SocketLike {
  readyState = 0
  private readonly listeners = new Map<string, Set<Listener>>()
  private readonly abort = new AbortController()
  private readonly replies = new Map<string, (accept: boolean) => void>()
  private started = false
  private unsubscribe?: ReturnType<SubscribeCuaRevocation>

  private readonly deps: {
    /** The Mac-side standing-access re-check (MEP-393); absent refuses every call. */
    gate?: CuaGate
    native?: NativeCua
    onRevoked?: SubscribeCuaRevocation
    inputCleanup: CuaInputCleanup
    /** The bundled Cua Driver, which runs `tool`. */
    driver: () => ServerConfig | null
    host: (key: string, session: string, config: ServerConfig) => CuaHost
    policy: CuaCallPolicy // Mexerica's computer-side guard (MEP-712), never absent
    /** Whether the person paused computer use here; while paused nothing runs. */
    paused?: () => boolean
    /** The kind's current cut mark; a person's stop changes it. Absent runs without one. */
    stopMark?: (kind: 'screen' | 'apps') => string
  }

  constructor(deps: Partial<LocalCuaStream['deps']> = {}) {
    this.deps = {
      driver: () => null,
      inputCleanup: cuaInputCleanup,
      host: (key, session, config) => {
        const host: CuaHost = new CuaHost(
          session,
          config,
          () => {
            if (hosts.get(key) === host) hosts.delete(key)
          },
          undefined,
          this.deps.inputCleanup,
        )

        return host
      },
      ...deps,
      policy: deps.policy ?? cuaCallPolicy(),
    }
    queueMicrotask(() => {
      if (this.readyState !== 0) return
      this.readyState = 1
      this.emit('open', {})
    })
  }

  addEventListener(type: string, listener: Listener): void {
    const listeners = this.listeners.get(type) ?? new Set<Listener>()

    listeners.add(listener)
    this.listeners.set(type, listeners)
  }

  send(data: string): void {
    if (this.readyState !== 1) return
    let message: { t?: string; id?: string; accept?: boolean } & Partial<CuaCall>

    try {
      message = JSON.parse(data) as typeof message
    } catch {
      return
    }
    if (message.t === 'elicit-reply' && message.id) {
      this.replies.get(message.id)?.(message.accept === true)
      this.replies.delete(message.id)

      return
    }
    if (message.t !== 'call' || this.started || !message.session || !message.turn) return
    this.started = true
    const call = message as CuaCall
    const mark =
      typeof call.stopMark === 'string' ? call.stopMark : this.deps.stopMark?.(callAccessKind(call))

    void this.run(call, mark).then((result) => {
      if (this.readyState !== 1) return
      this.emit('message', { data: JSON.stringify({ t: 'result', result: fitFrame(result) }) })
      this.close()
    })
  }

  close(): void {
    if (this.readyState === 3) return
    this.readyState = 3
    this.unsubscribe?.()
    this.cancel()
    this.emit('close', { code: 1000 })
    this.listeners.clear()
  }

  private cancel(): void {
    this.abort.abort()
    for (const reply of this.replies.values()) reply(false)
    this.replies.clear()
  }

  private async run(call: CuaCall, mark: string | undefined): Promise<CuaToolResult> {
    // The final word is this computer's (MEP-393): the kind must be switched
    // on here and nobody may hold the screen, whatever the server decided.
    // Re-checked at every step of a run: the human hold landing mid-call (or
    // the emergency stop) aborts what is in flight, not only the next call.
    const kind = callAccessKind(call)
    const chat = call.approvedInChat === true

    const signal = this.abort.signal
    // A person's stop after the call was sent cuts it, even after access is back (MEP-1077).
    const uncut = () => this.deps.stopMark === undefined || this.deps.stopMark(kind) === mark
    const gate = () => {
      this.unsubscribe?.refresh?.()

      return (
        !signal.aborted &&
        uncut() &&
        this.deps.paused?.() !== true &&
        !skybergaLocked() &&
        this.deps.gate?.(kind, chat) === true
      )
    }
    const native = this.deps.native

    const protectedChrome = () =>
      native?.chrome?.session &&
      (call.code !== undefined || !['list_apps', 'get_guide'].includes(call.tool ?? ''))
    let veto: ReturnType<typeof setInterval> | undefined

    try {
      if (call.tool === 'chrome_stop')
        return await runChromeTool(native?.chrome, call, signal, gate)
      this.unsubscribe = this.deps.onRevoked?.((revoked) => {
        if (revoked === 'all' || revoked === kind || !uncut()) this.cancel()
      })
      if (this.deps.paused?.()) return failed(PAUSED)
      if (!uncut()) return failed(STOPPED)
      if (!gate()) return failed('Computer access is off on this computer, so nothing ran.')
      veto = setInterval(() => {
        if (!gate() || (!reservedNativeTool(call.tool) && protectedChrome())) this.cancel()
      }, 250)
      veto.unref?.()
      const cleanup = this.deps.inputCleanup

      if (cleanup.blocked && !(await cleanup.recover())) return failed(CUA_INPUT_BLOCKED)
      if (!gate()) return failed('The call was cancelled before it ran.')
      noteComputerUse()
      if (isMacInputTool(call.tool))
        return (
          (await native?.mac?.run(call, signal, gate)) ??
          failed('macOS keyboard input is unavailable.')
        )
      if (!isChromeTool(call.tool) && reservedNativeTool(call.tool))
        return failed('Unknown native Computer Use tool.')
      const verdict = await this.deps.policy(call)

      if (!verdict.allow) return failed(verdict.reason)
      if (!gate()) return failed('Computer access was revoked.')
      if (isChromeTool(call.tool)) return await runChromeTool(native?.chrome, call, signal, gate)
      if (protectedChrome())
        return failed(
          'The legacy Computer Use driver is paused while this Chrome profile is connected.',
        )

      return await this.runLegacy(call, () => gate() && !protectedChrome())
    } catch (error) {
      return failed(
        reservedNativeTool(call.tool)
          ? 'The native Computer Use operation failed.'
          : error instanceof Error
            ? error.message
            : String(error),
      )
    } finally {
      clearInterval(veto)
    }
  }

  private async runLegacy(call: CuaCall, allowed: () => boolean): Promise<CuaToolResult> {
    if (isInputCall(call))
      return failed('Computer input is blocked because the destination cannot be verified.')
    const config = this.deps.driver()

    if (!config)
      return failed(
        brandText('This Nuphos build has no Cua Driver. Update Nuphos on this computer.'),
      )
    const key = `driver:${call.session}`
    let host = hosts.get(key)

    if (!host) {
      host = this.deps.host(key, call.session, config)
      hosts.set(key, host)
    }
    const elicit = (request: CuaElicitation) =>
      new Promise<boolean>((resolve) => {
        if (this.readyState !== 1 || this.abort.signal.aborted) {
          resolve(false)

          return
        }
        const id = randomUUID()

        this.replies.set(id, resolve)
        this.emit('message', { data: JSON.stringify({ t: 'elicit', id, ...request }) })
      })

    return await host.run(call, this.abort.signal, elicit, allowed)
  }

  private emit(type: string, event: SocketEvent): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
}

/**
 * The Mac-side re-check (MEP-393): a call runs only when its kind is switched
 * on on this computer and no person holds the screen from their phone.
 * `gate` is installed by the host (Desktop or CLI); without one, nothing runs.
 */
export type CuaGate = (kind: 'screen' | 'apps', approvedInChat?: boolean) => boolean
type SubscribeCuaRevocation = (
  listener: Parameters<typeof onComputerAccessRevoked>[1],
) => (() => void) & { refresh?: () => void }

export function callAccessKind(call: { computerAccess?: unknown }): 'screen' | 'apps' {
  return call.computerAccess === 'screen' ? 'screen' : 'apps'
}

/**
 * Tool streams a device tunnel serves; Computer Use where the bundle ships a driver, a Mac or a
 * Windows computer (#5269). Desktop passes `ask`, which raises macOS's prompt for the grants its
 * embedded driver needs; the CLI's driver asks for its own. Windows asks for neither.
 */
export const localToolStreams = (
  bundleRoot: string,
  ask?: () => void,
  platform = process.platform,
  gate?: CuaGate,
  terminalGate?: (approvedInChat: boolean) => boolean,
  native?: NativeCua,
  onRevoked?: SubscribeCuaRevocation,
  stopMark?: (kind: 'screen' | 'apps' | 'terminal') => string,
  paused?: () => boolean,
) => ({
  connectExec: (): SocketLike =>
    new LocalExecStream({
      terminalGate,
      paused,
      ...(stopMark ? { stopMark: () => stopMark('terminal') } : {}),
    }),
  ...(platform === 'darwin' || platform === 'win32' || native?.chrome
    ? {
        connectCua: (): SocketLike =>
          new LocalCuaStream({
            gate,
            native,
            onRevoked,
            stopMark,
            paused,
            driver: () => {
              // Only macOS has grants to ask for, and only there does Desktop embed the driver.
              if (platform !== 'darwin' && platform !== 'win32') return null
              const embedded = platform === 'darwin' && Boolean(ask)

              if (embedded) ask?.()

              return cuaDriverConfig(bundleRoot, embedded, platform)
            },
          }),
      }
    : {}),
})
