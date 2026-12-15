// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { spawn } from 'node:child_process'

import { OutputBuffer } from './output-buffer.ts'
import { signalGroup, stopTree } from './process-tree.ts'
import { RESTART_WINDOW, closedCircuit, restartPolicy } from './restart-policy.ts'

import type {
  CommandSnapshot,
  OutputChunk,
} from '../../src/mexerica/project-workspaces/contract.ts'
import type { Circuit } from './restart-policy.ts'
import type { ChildProcess, SpawnOptions } from 'node:child_process'

type SpawnCommand = (file: string, args: string[], options: SpawnOptions) => ChildProcess
type Prepared = { executable: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv }
type OutputStream = OutputChunk['stream']
export type MaskOutput = (stream: OutputStream, text: string | null) => string
export type RunConfig = {
  key: string
  workspace: string
  commandId: string
  projectKey: string
  scope: string
  keepRunning: boolean
  prepare: () => Promise<Prepared>
  load: () => Circuit
  save: (circuit: Circuit) => void
}

type Instance = {
  config: RunConfig
  snapshot: CommandSnapshot
  circuit: Circuit
  child?: ChildProcess
  flush?: () => void
  timer?: NodeJS.Timeout
  generation: number
  stopping?: Promise<void>
  manuallyStopped: boolean
  output: OutputBuffer
}

export class ProcessManager {
  private readonly instances = new Map<string, Instance>()

  private readonly mask: () => MaskOutput
  private readonly now: () => number
  private readonly spawnProcess: SpawnCommand
  private readonly terminate: typeof stopTree
  private readonly changed: (scope: string) => void

  constructor(
    mask: () => MaskOutput,
    now = Date.now,
    spawnProcess: SpawnCommand = spawn,
    terminate = stopTree,
    changed: (scope: string) => void = () => {},
  ) {
    this.mask = mask
    this.now = now
    this.spawnProcess = spawnProcess
    this.terminate = terminate
    this.changed = changed
  }

  snapshot(config: RunConfig): CommandSnapshot {
    const current = this.instances.get(config.key)

    if (current) return { ...current.snapshot }
    const circuit = config.load()

    return { state: circuit.open ? 'circuit-open' : 'stopped', restarts: circuit.attempts.length }
  }

  output(key: string, cursor: number) {
    return this.instances.get(key)?.output.since(cursor) ?? []
  }

  private persist(run: Instance, circuit: Circuit) {
    run.config.save(circuit)
    run.circuit = circuit
  }

  private append(run: Instance, stream: OutputStream, text: string) {
    if (!text) return
    run.output.append(stream, text)
    this.changed(run.config.scope)
  }

  async start(
    config: RunConfig,
    mode: 'manual' | 'auto' | 'restart' = 'manual',
    guard?: () => void,
  ) {
    let run = this.instances.get(config.key)

    if (!run) {
      run = {
        config,
        snapshot: this.snapshot(config),
        circuit: config.load(),
        generation: 0,
        manuallyStopped: false,
        output: new OutputBuffer(),
      }
      this.instances.set(config.key, run)
    }
    if (mode === 'restart') {
      await this.stop(run)
      this.persist(run, closedCircuit())
    }
    if (run.stopping) await run.stopping
    if (this.instances.get(config.key) !== run) return
    if (
      run.child ||
      run.timer ||
      run.snapshot.state === 'starting' ||
      run.circuit.open ||
      (mode === 'auto' && (run.manuallyStopped || run.snapshot.state !== 'stopped'))
    )
      return
    run.config = config
    run.manuallyStopped = false
    await this.launch(run, false, guard)
  }

  private async launch(run: Instance, retry: boolean, guard?: () => void) {
    const generation = ++run.generation

    run.timer = undefined
    run.snapshot = { state: 'starting', restarts: run.circuit.attempts.length }
    this.changed(run.config.scope)
    try {
      const prepared = await run.config.prepare()

      if (run.generation !== generation) return
      guard?.()
      if (retry) {
        const now = this.now()

        this.persist(run, {
          open: false,
          attempts: [...run.circuit.attempts.filter((time) => now - time < RESTART_WINDOW), now],
        })
      }
      this.runChild(run, generation, prepared)
    } catch {
      if (run.generation === generation) this.fail(run)
    }
  }

  private fail(run: Instance) {
    run.snapshot = { state: 'failed', restarts: run.circuit.attempts.length }
    this.changed(run.config.scope)
    // A missing executable, invalid directory or unwritable circuit store requires intervention.
  }

  private runChild(run: Instance, generation: number, prepared: Prepared) {
    const mask = this.mask()

    run.flush = () => {
      this.append(run, 'stdout', mask('stdout', null))
      run.flush = undefined
    }
    const child = this.spawnProcess(prepared.executable, prepared.args, {
      cwd: prepared.cwd,
      env: prepared.env,
      shell: false,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    run.child = child
    const startedAt = this.now()

    run.snapshot = {
      state: 'starting',
      pid: child.pid,
      startedAt,
      restarts: run.circuit.attempts.length,
    }
    child.once('spawn', () => {
      if (run.generation === generation) {
        run.snapshot.state = 'running'
        this.changed(run.config.scope)
      }
    })
    for (const stream of ['stdout', 'stderr'] as const) {
      child[stream]?.setEncoding('utf8').on('data', (chunk: string) => {
        if (run.generation === generation) this.append(run, stream, mask(stream, chunk))
      })
    }
    let spawnFailed = false

    child.once('error', () => {
      spawnFailed = true
    })
    child.once('exit', () => {
      // A child can leave descendants holding the stdout pipe and delay 'close'.
      if (child.pid && process.platform !== 'win32' && run.generation === generation)
        signalGroup(child.pid, 'SIGKILL')
    })
    child.once('close', (code, signal) => {
      if (run.generation !== generation) return
      run.flush?.()
      run.child = undefined
      if (spawnFailed) return this.fail(run)
      this.exited(run, startedAt, code, signal)
    })
  }

  private exited(
    run: Instance,
    startedAt: number,
    code: number | null,
    signal: NodeJS.Signals | null,
  ) {
    const now = this.now()
    const { circuit, delay: wait } = restartPolicy(
      run.circuit,
      now,
      startedAt,
      run.config.keepRunning,
    )

    try {
      this.persist(run, circuit)
    } catch {
      return this.fail(run)
    }
    run.snapshot = {
      state: circuit.open ? 'circuit-open' : code === 0 ? 'exited' : 'failed',
      startedAt,
      code,
      signal,
      restarts: circuit.attempts.length,
    }
    if (wait !== null) {
      run.snapshot.state = 'restarting'
      run.snapshot.retryAt = now + wait
      run.timer = setTimeout(() => void this.launch(run, true), wait)
      run.timer.unref()
    }
    this.changed(run.config.scope)
  }

  private async stop(run: Instance) {
    if (run.stopping) return run.stopping
    run.flush?.()
    run.manuallyStopped = true
    run.generation++
    clearTimeout(run.timer)
    run.timer = undefined
    run.snapshot.state = 'stopping'
    this.changed(run.config.scope)
    const child = run.child

    run.stopping = Promise.resolve()
      .then(async () => {
        if (child) await this.terminate(child)
        run.child = undefined
        run.snapshot = {
          state: run.circuit.open ? 'circuit-open' : 'stopped',
          restarts: run.circuit.attempts.length,
        }
      })
      .finally(() => {
        run.stopping = undefined
        this.changed(run.config.scope)
      })
    await run.stopping
  }

  async stopKey(key: string) {
    const run = this.instances.get(key)

    if (run) await this.stop(run)
  }

  active(match: (config: RunConfig) => boolean) {
    return [...this.instances.values()].filter(
      (run) =>
        match(run.config) &&
        Boolean(run.child || run.timer || run.stopping || run.snapshot.state === 'starting'),
    )
  }

  async stopMatching(match: (config: RunConfig) => boolean, forget = false) {
    await Promise.all(
      [...this.instances.values()]
        .filter((run) => match(run.config))
        .map(async (run) => {
          await this.stop(run)
          if (forget) this.instances.delete(run.config.key)
        }),
    )
  }
}
