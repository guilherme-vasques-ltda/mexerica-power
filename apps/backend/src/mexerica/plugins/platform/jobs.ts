import { config } from '@/config'

import { createJobs } from './jobs-engine'
import { defaultLifecycle } from './lifecycle'
import { officialRegistry } from './registry'
import { pluginStore } from './store'

import type { JobsDeps } from './jobs-model'

export { JOB_LIMITS, JobNotDispatched, UncertainEffect, backoff } from './jobs-model'
export type { JobKind, JobRun, JobsDeps } from './jobs-model'
export { createJobs } from './jobs-engine'

/**
 * Ticks the job table beside the delegation worker. The flag is read on every tick, so with it off
 * nothing is claimed, run or scheduled. Returns the disposer for the one existing worker to call.
 */
export function startPlatformWork(
  deps: JobsDeps,
  enabled: () => boolean = () => config.mexericaPluginPlatform.enabled,
  everyMs = 5_000,
) {
  const jobs = createJobs(deps)
  let running = false
  const timer = setInterval(() => {
    if (running || !enabled()) return
    running = true
    void jobs
      .tick()
      .catch(() => {
        console.warn('[plugins] platform work unavailable')
      })
      .finally(() => {
        running = false
      })
  }, everyMs)

  timer.unref()

  return () => {
    clearInterval(timer)
  }
}

/** No official plugin has backend code yet, so nothing is scheduled and the table stays empty. */
export function platformJobsDeps(): JobsDeps {
  const manifest = (pluginId: string) => officialRegistry().entries.find((m) => m.id === pluginId)
  const lifecycle = defaultLifecycle(manifest, () => undefined)

  return {
    manifest,
    instance: async (key) => {
      const found = await pluginStore.get(key)

      return found.found ? found.row : undefined
    },
    run: async (key, jobId, run) => {
      await lifecycle.invoke(key, `job:${jobId}`, run)
    },
  }
}
