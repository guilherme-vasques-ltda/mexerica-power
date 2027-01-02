import type { ActivitySink } from './activity'
import type { InstanceKey, InstanceRow } from './store'
import type { JobRow } from './work'
import type { PluginManifest } from '@mexerica/plugin-sdk'

export const JOB_LIMITS = {
  attempts: 3,
  backoffMs: 5_000,
  backoffCapMs: 300_000,
  concurrent: 4,
  /** A slot missed by more than this many periods is skipped, not replayed in a burst. */
  lateFactor: 2,
  leaseGraceMs: 15_000,
} as const

/** The job may already have made a change. It is held until someone verifies the result. */
export class UncertainEffect extends Error {
  constructor() {
    super('uncertain_effect')
    this.name = 'UncertainEffect'
  }
}

export type JobRun = { signal: AbortSignal; attempt: number; runKey: string }
export type JobKind = 'read' | 'effect'

export type JobsDeps = {
  manifest: (pluginId: string) => PluginManifest | undefined
  instance: (key: InstanceKey) => Promise<InstanceRow | undefined>
  /** Runs the plugin's job handler under the current generation; throws if the instance is off. */
  run: (key: InstanceKey, jobId: string, run: JobRun) => Promise<unknown>
  /** A `read` job may be taken over after a crash; an `effect` job may not. Unknown is `effect`. */
  kind?: (pluginId: string, jobId: string) => JobKind
  activity?: ActivitySink
  now?: () => number
  owner?: string
}

export async function runJob(
  run: (signal: AbortSignal) => Promise<unknown>,
  timeoutMs: number,
): Promise<{ ok: true } | { ok: false; error: unknown }> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined

  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('timeout'))
        controller.abort()
      }, timeoutMs)
    })

    await Promise.race([timeout, run(controller.signal)])

    return { ok: true }
  } catch (error) {
    return { ok: false, error }
  } finally {
    clearTimeout(timer)
  }
}

export const teamKey = (row: Pick<JobRow, 'teamId' | 'pluginId' | 'instanceId'>): InstanceKey => ({
  teamId: row.teamId,
  pluginId: row.pluginId,
  instanceId: row.instanceId,
  subjectKind: 'team',
  subjectId: row.teamId,
})

export const backoff = (attempt: number) =>
  Math.min(JOB_LIMITS.backoffMs * 4 ** (attempt - 1), JOB_LIMITS.backoffCapMs)

export const isLive = (row: InstanceRow | undefined, generation: number) =>
  !!row && row.desired === 'active' && row.effective === 'active' && row.generation === generation
