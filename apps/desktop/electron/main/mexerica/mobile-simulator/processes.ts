// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { spawn } from 'node:child_process'

import { stopTree } from '../../../project-workspaces/process-tree.ts'

import { MobileSimulatorFailure } from './errors.ts'

import type { CommandSpec } from './commands.ts'
import type { ChildProcess, SpawnOptions } from 'node:child_process'

export type SpawnProcess = (file: string, args: string[], options: SpawnOptions) => ChildProcess
export type TerminateProcess = (child: ChildProcess) => Promise<void>

type Entry = { child: ChildProcess; ownerId: string; key: string; pid: number }

export class ProcessRegistry {
  private readonly entries = new Map<number, Entry>()
  private readonly spawnProcess: SpawnProcess
  private readonly terminate: TerminateProcess

  constructor(spawnProcess: SpawnProcess = spawn, terminate: TerminateProcess = stopTree) {
    this.spawnProcess = spawnProcess
    this.terminate = terminate
  }

  private findByKey(key: string): Entry | undefined {
    return [...this.entries.values()].find((entry) => entry.key === key)
  }

  start(spec: CommandSpec, meta: { ownerId: string; key: string }): boolean {
    if (this.findByKey(meta.key)) return false
    let child: ChildProcess

    try {
      child = this.spawnProcess(spec.file, spec.args, {
        shell: false,
        windowsHide: true,
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'ignore', 'ignore'],
      })
    } catch {
      throw new MobileSimulatorFailure('failed')
    }
    const pid = child.pid

    if (pid === undefined) {
      child.once('error', () => undefined)
      throw new MobileSimulatorFailure('failed')
    }
    const entry: Entry = { child, ownerId: meta.ownerId, key: meta.key, pid }

    this.entries.set(pid, entry)
    const forget = () => {
      if (this.entries.get(pid) === entry) this.entries.delete(pid)
    }

    child.once('exit', forget)
    child.once('close', forget)
    child.once('error', forget)

    return true
  }

  private async kill(entry: Entry): Promise<void> {
    if (this.entries.get(entry.pid) !== entry) return
    this.entries.delete(entry.pid)
    try {
      await this.terminate(entry.child)
    } catch {
      throw new MobileSimulatorFailure('failed')
    }
  }

  async stopKey(key: string): Promise<boolean> {
    const entry = this.findByKey(key)

    if (!entry) return false
    await this.kill(entry)

    return true
  }

  async release(ownerId: string): Promise<number> {
    const matches = [...this.entries.values()].filter((entry) => entry.ownerId === ownerId)

    await Promise.allSettled(matches.map((entry) => this.kill(entry)))

    return matches.length
  }

  async stopAll(): Promise<number> {
    const matches = [...this.entries.values()]

    await Promise.allSettled(matches.map((entry) => this.kill(entry)))

    return matches.length
  }

  hasKey(key: string): boolean {
    return Boolean(this.findByKey(key))
  }

  activePids(): number[] {
    return [...this.entries.keys()]
  }
}
