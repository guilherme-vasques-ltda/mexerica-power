// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'

import { taskkillTree } from '../main/local-runtime/process-tree.ts'

import type { ChildProcess } from 'node:child_process'

export function signalGroup(pid: number, signal: NodeJS.Signals) {
  try {
    process.kill(-pid, signal)
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) throw error
  }
}

export function closeCommandPipes(child: ChildProcess) {
  child.stdout?.destroy()
  child.stderr?.destroy()
}

export function observeCommandExit(
  child: ChildProcess,
  current: () => boolean,
  complete: (code: number | null, signal: NodeJS.Signals | null, failed: boolean) => void,
) {
  let settled = false
  let failed = false
  const finish = (code: number | null, signal: NodeJS.Signals | null) => {
    if (settled) return
    settled = true
    try {
      if (current() && child.pid && process.platform !== 'win32') signalGroup(child.pid, 'SIGKILL')
    } catch {
      failed = true
    } finally {
      // A detached descendant may keep its inherited pipe open after the leader exits.
      closeCommandPipes(child)
    }
    if (current()) complete(code, signal, failed)
  }

  child.once('error', () => {
    failed = true
    if (child.pid === undefined) finish(null, null)
  })
  child.once('exit', finish)
  child.once('close', finish)
}

export async function stopTree(child: ChildProcess) {
  const { pid } = child

  if (pid === undefined) return
  const exited = child.exitCode !== null || child.signalCode !== null || awaitableExit(child)

  if (process.platform === 'win32') {
    await taskkillTree(pid)
    if (child.exitCode === null && child.signalCode === null) child.kill()
  } else {
    signalGroup(pid, 'SIGTERM')
    await delay(500)
    signalGroup(pid, 'SIGKILL')
  }
  if (!(await exited)) throw new Error('Project command did not stop')
}

function awaitableExit(child: ChildProcess) {
  return once(child, 'exit', { signal: AbortSignal.timeout(12_000) }).then(
    () => true,
    () => false,
  )
}
