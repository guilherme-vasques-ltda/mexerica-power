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

export async function stopTree(child: ChildProcess) {
  const { pid } = child

  if (pid === undefined) return
  const closed = once(child, 'close', { signal: AbortSignal.timeout(12_000) }).then(
    () => true,
    () => false,
  )

  if (process.platform === 'win32') {
    await taskkillTree(pid)
    if (child.exitCode === null && child.signalCode === null) child.kill()
  } else {
    signalGroup(pid, 'SIGTERM')
    await delay(500)
    signalGroup(pid, 'SIGKILL')
  }
  if (!(await closed)) throw new Error('Project command did not stop')
}
