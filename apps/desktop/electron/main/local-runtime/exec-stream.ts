import { noteComputerUse } from '../../mexerica/computer-use-activity.ts'
import { skybergaLocked } from '../mexerica/skyberga/entry.ts'
import { randomUUID } from 'node:crypto'

import { abortClientTools, normalizeToolError, runLocalCommand } from '../../agent/local-exec.ts'

import type { SocketEvent, SocketLike } from './tunnel-client.ts'

type Listener = (event: SocketEvent) => void

/** A dock-terminal dispatch, as `runDockTerminal` reads it. */
export function isTerminalDispatch(command: string): boolean {
  try {
    const parsed = JSON.parse(command) as {
      action?: unknown
      teamId?: unknown
      sessionId?: unknown
    }

    return (
      typeof parsed.action === 'string' &&
      ['open', 'list', 'read', 'write', 'interrupt'].includes(parsed.action) &&
      typeof parsed.sessionId === 'string'
    )
  } catch {
    return false
  }
}

/** Whether the server marked this terminal dispatch as approved on the chat card. */
export function approvedInChatOf(command: string): boolean {
  try {
    return (JSON.parse(command) as { approvedInChat?: unknown }).approvedInChat === true
  } catch {
    return false
  }
}

/** What the model reads while the person has paused computer use here (MEP-1077). */
export const COMPUTER_USE_PAUSED =
  'The person paused computer use on this computer, so nothing ran. Wait for them to resume it there, then ask again.'

/** The computer's cut mark the server stamped on this terminal dispatch (MEP-1077). */
export function stopMarkOf(command: string): string | undefined {
  try {
    const mark = (JSON.parse(command) as { stopMark?: unknown }).stopMark

    return typeof mark === 'string' ? mark : undefined
  } catch {
    return undefined
  }
}

/** A single command behaves like the other streams multiplexed on the device
 * tunnel. Closing it (disconnect, logout, timeout) cancels the local process. */
export class LocalExecStream implements SocketLike {
  readyState = 0
  private readonly id = `device-exec:${randomUUID()}`
  private readonly listeners = new Map<string, Set<Listener>>()
  private started = false

  private readonly deps: {
    runLocalCommand: typeof runLocalCommand
    abortClientTools: typeof abortClientTools
    /** The Mac-side terminal re-check (MEP-393); absent refuses terminal dispatches. */
    terminalGate?: (approvedInChat: boolean) => boolean
    /** The terminal's current cut mark (MEP-1077); a dispatch stamped with another never runs. */
    stopMark?: () => string
    /** Whether the person paused computer use here; while paused no terminal dispatch runs. */
    paused?: () => boolean
  }

  constructor(deps: Partial<LocalExecStream['deps']> = {}) {
    this.deps = { runLocalCommand, abortClientTools, ...deps }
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

  send(command: string): void {
    if (this.readyState !== 1 || this.started) return
    // Terminal dispatches carry the dock-terminal JSON; the Mac re-checks the
    // terminal switch and the human hold before running any of them (MEP-393).
    const terminal = isTerminalDispatch(command)
    const stamped = terminal ? stopMarkOf(command) : undefined
    const cut = stamped !== undefined && this.deps.stopMark?.() !== stamped
    const paused = terminal && this.deps.paused?.() === true

    if (
      skybergaLocked() ||
      paused ||
      cut ||
      (terminal && !this.deps.terminalGate?.(approvedInChatOf(command)))
    ) {
      this.emit('message', {
        data: JSON.stringify({
          stdout: '',
          stderr: paused
            ? COMPUTER_USE_PAUSED
            : cut
              ? 'The person stopped computer use after this request was sent, so nothing ran.'
              : 'Terminal access is off on this computer, so nothing ran.',
          exitCode: 1,
        }),
      })
      this.close()

      return
    }
    this.started = true
    if (terminal) noteComputerUse()
    void this.deps
      .runLocalCommand(command, { sessionId: this.id })
      .catch((error: unknown) => ({
        stdout: '',
        stderr: normalizeToolError(error),
        exitCode: 1,
      }))
      .then((result) => {
        if (this.readyState !== 1) return
        this.started = false
        this.emit('message', { data: JSON.stringify(result) })
        this.close()
      })
  }

  close(): void {
    if (this.readyState === 3) return
    this.readyState = 3
    if (this.started) this.deps.abortClientTools(this.id)
    this.emit('close', { code: 1000 })
    this.listeners.clear()
  }

  private emit(type: string, event: SocketEvent): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
}
