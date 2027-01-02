import { WorkerMeter } from './meter.ts'
import { resourceMonitor } from './registry.ts'

import type { ChildProcess } from 'node:child_process'

export type UsageEvent = {
  kind: 'resourceUsage'
  id: number
  elapsed: number
  cpu: number
  memory: number
}

export function watchWorker(
  child: ChildProcess,
  scope: { account: AbortSignal; team: string; chat: string; signal: AbortSignal },
  stop: () => void,
) {
  const live = () => !scope.signal.aborted && child.connected
  const meter = new WorkerMeter((request) => {
    if (!live()) throw new Error('Worker unavailable')
    child.send(request, (error) => {
      if (error) meter.close()
    })
  })
  const end = async () => {
    if (!live()) return false

    return new Promise<boolean>((resolve) => {
      const finish = (exited: boolean) => {
        clearTimeout(timer)
        child.off('exit', exitedWorker)
        resolve(exited)
      }
      const exitedWorker = () => {
        stop()
        finish(true)
      }
      const timer = setTimeout(() => finish(false), 2_000)

      child.once('exit', exitedWorker)
      try {
        child.disconnect()
      } catch {
        finish(false)
      }
    })
  }
  const dispose = resourceMonitor.register(scope, scope.chat, {
    sample: () => meter.sample(),
    stop: () => {
      if (scope.signal.aborted || child.exitCode !== null || child.signalCode !== null) return false
      stop()

      return true
    },
    end,
  })

  return {
    receive: ({ id, elapsed, cpu, memory }: UsageEvent) => meter.receive(id, elapsed, cpu, memory),
    close: () => {
      dispose()
      meter.close()
    },
  }
}
