import { randomUUID } from 'node:crypto'

import { abortClientTools, normalizeToolError, runLocalCommand } from '../../agent/local-exec.ts'
import { noteComputerUse } from '../../mexerica/computer-use-activity.ts'
import { skybergaLocked } from '../mexerica/skyberga/entry.ts'

import { LocalStream } from './local-stream.ts'

/**
 * A dock-terminal dispatch, as `runDockTerminal` reads it: whether the server marked it as approved
 * on the chat card, and the computer's cut mark it stamped on it (MEP-1077).
 */
function terminalDispatch(
  command: string,
): { approvedInChat: boolean; stopMark?: string } | undefined {
  try {
    const { action, sessionId, approvedInChat, stopMark } = JSON.parse(command) as Record<
      string,
      unknown
    >

    if (
      typeof action !== 'string' ||
      !['open', 'list', 'read', 'write', 'interrupt'].includes(action) ||
      typeof sessionId !== 'string'
    )
      return undefined

    return {
      approvedInChat: approvedInChat === true,
      stopMark: typeof stopMark === 'string' ? stopMark : undefined,
    }
  } catch {
    return undefined
  }
}

/** What the model reads while the person has paused computer use here (MEP-1077). */
export const COMPUTER_USE_PAUSED =
  'The person paused computer use on this computer, so nothing ran. Wait for them to resume it there, then ask again.'

/** A single command behaves like the other streams multiplexed on the device
 * tunnel. Closing it (disconnect, logout, timeout) cancels the local process. */
export class LocalExecStream extends LocalStream {
  private readonly id = `device-exec:${randomUUID()}`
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
    super()
    this.deps = { runLocalCommand, abortClientTools, ...deps }
  }

  send(command: string): void {
    if (this.readyState !== 1 || this.started) return
    // Terminal dispatches carry the dock-terminal JSON; the Mac re-checks the
    // terminal switch and the human hold before running any of them (MEP-393).
    const terminal = terminalDispatch(command)
    const stamped = terminal?.stopMark
    const cut = stamped !== undefined && this.deps.stopMark?.() !== stamped
    const paused = terminal !== undefined && this.deps.paused?.() === true

    if (
      skybergaLocked() ||
      paused ||
      cut ||
      (terminal && !this.deps.terminalGate?.(terminal.approvedInChat))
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

  protected override release(): void {
    if (this.started) this.deps.abortClientTools(this.id)
  }
}
