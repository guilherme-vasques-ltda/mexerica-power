// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { brandText } from '../../../src/mexerica/brand.ts'

import { CUA_CLIENT } from './agent-home.ts'
import { CUA_INPUT_BLOCKED, cuaInputCleanup } from './cua-input-cleanup.ts'
import { CuaTransport } from './cua-transport.ts'

import type { CuaInputCleanup, ReleaseCuaInput } from './cua-input-cleanup.ts'

export { CUA_INPUT_BLOCKED, CuaInputCleanup, cuaInputCleanup } from './cua-input-cleanup.ts'

import type { CuaPolicyCall } from '../../mexerica/cua-policy.ts'

/** What one `local_cua` call asks of this computer: Codex JavaScript, or one Cua Driver tool. */
export type CuaCall = CuaPolicyCall & {
  session: string
  turn: string
  team?: string
  title?: string
  timeoutMs?: number
  /** The standing-access kind the server classified this call as (MEP-393). */
  computerAccess?: 'screen' | 'apps'
  /** The owner approved this conversation on the chat card, not the computer's switch. */
  approvedInChat?: boolean
  /** The computer's cut mark the server saw when it sent the call; absent from an older server. */
  stopMark?: string
}

export type CuaElicitation = { message: string; meta: Record<string, unknown> }

export type CuaToolResult = {
  content: unknown[]
  isError?: boolean
  /** A dispatched action may already have reached the OS. */
  uncertainExecution?: boolean
}

export type ServerConfig = {
  command: string
  args: string[]
  env: Record<string, string>
  /** Native input cleanup after the direct driver is reaped, before a new host can run. */
  releaseInputOnInterrupt?: ReleaseCuaInput
}

/** The App's REPL drops its bindings, cursor and approvals when idle this long. */
export const CUA_IDLE_MS = 60_000
/** How long the App may take to clean up its turn before its process is stopped. */
const TURN_END_MS = 2_000
const CANCELLED = 'The call was cancelled before it ran.'
const REFUSED = 'Sky Computer Use native pipe startup failed'
const REFUSED_HELP = brandText(
  'Computer Use on this Mac refused Nuphos as its caller, so retrying will not help. Update the ChatGPT app on this Mac and try again.',
)

export const failed = (text: string): CuaToolResult => ({
  content: [{ type: 'text', text }],
  isError: true,
})

export function codexHome(env: NodeJS.ProcessEnv): string {
  return env.CODEX_HOME ?? path.join(env.HOME ?? os.homedir(), '.codex')
}

/**
 * One `cua_repl` (or Cua Driver) process per conversation, so the agent's JavaScript bindings
 * survive between calls the way they do under local Codex. Calls run one at a
 * time. It holds no state beyond the process: idle, it ends the App's turn,
 * forgets its approvals and exits.
 */
export class CuaHost {
  private readonly transport: CuaTransport

  /** Only the main-process input watchdog can arm the owned direct driver. */
  get child() {
    return this.transport.process
  }
  private turn: string | undefined
  private idle: ReturnType<typeof setTimeout> | undefined
  private ready: Promise<unknown> | undefined
  private queue: Promise<unknown> = Promise.resolve()
  private readonly session: string
  private readonly env: NodeJS.ProcessEnv
  private readonly inputCleanup: CuaInputCleanup

  constructor(
    session: string,
    config: ServerConfig,
    onExit: () => void,
    env: NodeJS.ProcessEnv = process.env,
    inputCleanup = cuaInputCleanup,
  ) {
    this.session = session
    this.env = env
    this.inputCleanup = inputCleanup
    this.transport = new CuaTransport(
      session,
      config,
      env,
      inputCleanup,
      () => this.turn,
      () => {
        clearTimeout(this.idle)
        onExit()
      },
    )
    this.resetIdle()
  }

  run(
    call: CuaCall,
    signal: AbortSignal,
    elicit: (request: CuaElicitation) => Promise<boolean>,
    stillAllowed: () => boolean = () => true,
  ): Promise<CuaToolResult> {
    const queued = AbortSignal.any([signal, this.transport.generation.signal])

    if (queued.aborted) return Promise.resolve(failed(CANCELLED))
    let dispatched = false
    const result = this.queue.then(() =>
      this.runNow(call, signal, queued, elicit, stillAllowed, () => {
        dispatched = true
      }),
    )

    this.queue = result.catch(() => {})
    let cancelQueued!: () => void
    const cancelled = new Promise<CuaToolResult>((resolve) => {
      cancelQueued = () => {
        if (!dispatched) resolve(failed(CANCELLED))
      }
      queued.addEventListener('abort', cancelQueued, { once: true })
    })

    return Promise.race([result, cancelled]).finally(() =>
      queued.removeEventListener('abort', cancelQueued),
    )
  }

  private async runNow(
    call: CuaCall,
    signal: AbortSignal,
    queued: AbortSignal,
    elicit: (request: CuaElicitation) => Promise<boolean>,
    stillAllowed: () => boolean,
    onDispatch: () => void,
  ): Promise<CuaToolResult> {
    if (queued.aborted) return failed(CANCELLED)
    this.ready ??= this.transport.initialize()
    await this.ready
    if (queued.aborted || !stillAllowed()) return failed(CANCELLED)
    if (this.inputCleanup.blocked) return failed(CUA_INPUT_BLOCKED)
    clearTimeout(this.idle)
    this.transport.elicit = elicit
    if (this.turn && this.turn !== call.turn) void this.endTurn()
    // Only the Codex App keeps per-turn state to end; a Cua Driver tool call has none.
    if (!call.tool) this.turn = call.turn
    const id = this.transport.nextId
    const cancel = () => {
      if (call.tool) {
        if (this.transport.activeDriverRequest === id) this.transport.transportLost()
      } else {
        this.transport.write({
          jsonrpc: '2.0',
          method: 'notifications/cancelled',
          params: { requestId: id },
        })
      }
    }

    signal.addEventListener('abort', cancel, { once: true })
    try {
      const response = await this.transport.request(
        'tools/call',
        call.tool
          ? { name: call.tool, arguments: call.arguments ?? {} }
          : {
              name: 'js',
              arguments: {
                code: call.code,
                ...(call.title ? { title: call.title } : {}),
                ...(call.timeoutMs ? { timeout_ms: call.timeoutMs } : {}),
              },
              _meta: { 'x-codex-turn-metadata': { session_id: this.session, turn_id: call.turn } },
            },
        () => {
          if (call.tool) this.transport.activeDriverRequest = id
          onDispatch()
        },
      )

      if (this.transport.finishInputCleanup) {
        await this.transport.retired
        const message =
          'Computer Use was interrupted after dispatch. The action may have reached the OS.'

        return {
          ...failed(
            this.transport.releaseFailed ? `${message} Native input cleanup failed.` : message,
          ),
          uncertainExecution: true,
        }
      }
      const error = response.error as { message?: string } | undefined

      if (error) return failed(error.message ?? 'Computer Use failed')
      const result = response.result as CuaToolResult

      return JSON.stringify(result.content).includes(REFUSED)
        ? { ...result, content: [...result.content, { type: 'text', text: REFUSED_HELP }] }
        : result
    } finally {
      signal.removeEventListener('abort', cancel)
      this.transport.elicit = undefined
      if (!this.transport.generation.signal.aborted) this.resetIdle()
    }
  }

  async close(): Promise<void> {
    if (!this.transport.generation.signal.aborted) {
      this.transport.generation.abort()
      clearTimeout(this.idle)
      if (this.transport.activeDriverRequest !== undefined) this.transport.transportLost()
      else {
        await this.endTurn()
        this.transport.process.kill()
      }
    }
    await this.transport.retired
  }

  private resetIdle(): void {
    this.idle = setTimeout(() => void this.close(), CUA_IDLE_MS)
    this.idle.unref()
  }

  /** Clears the App's cursor and per-turn state, as Codex's Stop hook and notify do. */
  private async endTurn(): Promise<void> {
    const turn = this.turn

    if (!turn) return
    this.turn = undefined
    const ended = this.transport
      .request('tools/call', {
        name: 'turn_ended',
        arguments: { hook_event_name: 'Stop', session_id: this.session, turn_id: turn },
      })
      .catch(() => {})
    const client = path.join(codexHome(this.env), CUA_CLIENT)

    if (existsSync(client))
      execFile(
        client,
        [
          'turn-ended',
          JSON.stringify({
            type: 'agent-turn-complete',
            'thread-id': this.session,
            'turn-id': turn,
          }),
        ],
        { env: { ...this.env, CODEX_HOME: codexHome(this.env) } },
        () => {},
      )
    await Promise.race([ended, new Promise((resolve) => setTimeout(resolve, TURN_END_MS))])
  }
}
