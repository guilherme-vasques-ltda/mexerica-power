// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { spawn } from 'node:child_process'
import { existsSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { CuaElicitation, CuaToolResult, ServerConfig } from './cua-host.ts'
import type { CuaInputCleanup } from './cua-input-cleanup.ts'

/** One driver process and its JSON-RPC requests. A broken transport retires the whole generation. */
export class CuaTransport {
  readonly process: ReturnType<typeof spawn>
  private readonly pending = new Map<number, (message: Record<string, unknown>) => void>()
  nextId = 1
  private buffer = ''
  readonly generation = new AbortController()
  private notifyClose!: () => void
  readonly retired = new Promise<void>((resolve) => {
    this.notifyClose = resolve
  }).then(() => this.retire())
  activeDriverRequest?: number
  private terminationRequested = false
  finishInputCleanup?: () => Promise<boolean>
  releaseFailed = false
  /** Answers the App's approval prompts for the call in flight. */
  elicit: ((request: CuaElicitation) => Promise<boolean>) | undefined
  /** Apps allowed "for this session", which the App leaves to its client to remember. */
  private readonly approved = new Set<string>()

  private readonly onExit: () => void
  private readonly inputCleanup: CuaInputCleanup
  private readonly releaseInput: ServerConfig['releaseInputOnInterrupt']

  constructor(
    config: ServerConfig,
    env: NodeJS.ProcessEnv,
    inputCleanup: CuaInputCleanup,
    onExit: () => void,
  ) {
    this.onExit = onExit
    this.inputCleanup = inputCleanup
    this.releaseInput = config.releaseInputOnInterrupt
    this.process = spawn(config.command, config.args, {
      env: { ...env, ...config.env },
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    if (process.env.NUPHOS_E2E === '1' && process.env.MEXERICA_SMOKE_HOME) {
      const folder = process.env.MEXERICA_SMOKE_HOME
      const trigger = join(folder, 'cut-engine')
      if (existsSync(join(folder, 'engine-exited'))) writeFileSync(join(folder, 'engine-restarted'), String(Date.now()))
      const check = setInterval(() => {
        if (!existsSync(trigger)) return
        renameSync(trigger, join(folder, 'engine-triggered'))
        this.process.once('exit', (_, signal) => {
          if (signal === 'SIGKILL') writeFileSync(join(folder, 'engine-exited'), String(Date.now()))
        })
        this.process.kill('SIGKILL')
      }, 100)
      check.unref()
      this.process.once('exit', () => clearInterval(check))
    }
    this.process.stdout
      ?.setEncoding('utf8')
      .on('data', (chunk: string) => this.read(chunk))
      .once('end', () => this.transportLost())
      .once('error', () => this.transportLost())
    this.process.stdin?.on('error', () => this.transportLost())
    this.process.on('error', () => this.transportLost())
    this.process.once('exit', (code, signal) => {
      if (code === 0 && !signal) return
      this.recordInterruptedDriver()
      this.generation.abort()
      this.process.stdout?.destroy()
    })
    // Drain stdout before retiring so a reply followed by a normal exit stays definite.
    this.process.once('close', () => this.notifyClose())
  }

  private async retire(): Promise<void> {
    this.recordInterruptedDriver()
    this.generation.abort()
    for (const resolve of this.pending.values())
      resolve({ error: { message: 'Computer Use exited' } })
    this.pending.clear()
    try {
      if (this.finishInputCleanup) this.releaseFailed = !(await this.finishInputCleanup())
    } finally {
      this.onExit()
    }
  }

  private recordInterruptedDriver(): void {
    if (this.activeDriverRequest !== undefined)
      this.finishInputCleanup ??= this.inputCleanup.begin(this.releaseInput)
  }

  transportLost(): void {
    this.recordInterruptedDriver()
    this.generation.abort()
    // The bundled driver runs with --direct. This child owns the native executor.
    if (
      !this.terminationRequested &&
      this.process.pid &&
      this.process.exitCode === null &&
      this.process.signalCode === null &&
      !this.process.killed
    ) {
      this.terminationRequested = true
      this.process.kill('SIGKILL')
    }
  }

  initialize(): Promise<unknown> {
    return (
      this.request('initialize', {
        protocolVersion: '2025-06-18',
        capabilities: { elicitation: {} },
        clientInfo: { name: 'nuphos-desktop', version: '1' },
      })
        .then(() => this.write({ jsonrpc: '2.0', method: 'notifications/initialized' }))
        // A server that failed to start fails the call itself instead.
        .catch(() => {})
    )
  }

  request(
    method: string,
    params: unknown,
    onDispatch?: () => void,
  ): Promise<Record<string, unknown>> {
    const id = this.nextId++

    return new Promise((resolve, reject) => {
      if (
        this.process.exitCode !== null ||
        this.process.signalCode !== null ||
        this.process.killed
      ) {
        reject(new Error('Computer Use exited'))

        return
      }
      if (!this.write({ jsonrpc: '2.0', id, method, params })) {
        reject(new Error('Computer Use transport closed'))

        return
      }
      this.pending.set(id, resolve)
      onDispatch?.()
    })
  }

  write(message: Record<string, unknown>): boolean {
    const stdin = this.process.stdin

    if (!stdin || stdin.destroyed || !stdin.writable) {
      this.transportLost()

      return false
    }
    stdin.write(`${JSON.stringify(message)}\n`)

    return true
  }

  private read(chunk: string): void {
    this.buffer += chunk
    let newline: number

    while ((newline = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, newline)

      this.buffer = this.buffer.slice(newline + 1)
      let message: Record<string, unknown>

      try {
        message = JSON.parse(line) as Record<string, unknown>
      } catch {
        continue
      }
      // Server-initiated requests share the id space with ours; only `method` tells them apart.
      if (typeof message.method === 'string') {
        if (message.id !== undefined && !this.finishInputCleanup) void this.answer(message)
        continue
      }
      const resolve = this.pending.get(message.id as number)

      if (resolve && this.activeDriverRequest === message.id) {
        const result = message.result as Partial<CuaToolResult> | undefined

        if ((!result || !Array.isArray(result.content)) && !message.error) {
          this.transportLost()

          return
        }
        // Once the transport fails, late replies cannot restore the interrupted generation.
        if (this.finishInputCleanup) return
        this.activeDriverRequest = undefined
      }
      this.pending.delete(message.id as number)
      resolve?.(message)
    }
  }

  private async answer(message: Record<string, unknown>): Promise<void> {
    if (message.method !== 'elicitation/create') {
      this.write({
        jsonrpc: '2.0',
        id: message.id,
        error: { code: -32601, message: `${String(message.method)} is not supported` },
      })

      return
    }
    const params = (message.params ?? {}) as { message?: string; _meta?: Record<string, unknown> }
    const meta = params._meta ?? {}
    const key = JSON.stringify([meta.connector_id, meta.tool_params ?? params.message])
    let accepted = this.approved.has(key)

    if (!accepted && this.elicit) {
      accepted = await this.elicit({ message: params.message ?? '', meta }).catch(() => false)
      if (accepted && Array.isArray(meta.persist) && meta.persist.includes('session'))
        this.approved.add(key)
    }
    if (this.finishInputCleanup) return
    this.write({
      jsonrpc: '2.0',
      id: message.id,
      result: accepted ? { action: 'accept', content: {} } : { action: 'decline' },
    })
  }
}
