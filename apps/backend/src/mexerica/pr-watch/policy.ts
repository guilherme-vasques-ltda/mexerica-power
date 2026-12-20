import type { PullHealth } from '@/lib/agent/github-pull-health'

export type PrWatchStatus = 'watching' | 'fixing' | 'green' | 'paused'

export type PrWatch = {
  enabled: boolean
  status: PrWatchStatus
  attempts: number
  lastCiId?: string
  updatedAt?: string
}

export const MAX_AUTO_FIXES = 3

export const DEFAULT_WATCH: PrWatch = { enabled: true, status: 'watching', attempts: 0 }

export type PrWatchInput = { ciId: string; health: PullHealth | null; root: boolean }

export type PrWatchDecision = {
  wake: boolean
  next: PrWatch | null
  notify: 'green' | 'paused' | null
}

function stamped(current: PrWatch, ciId: string, changes: Partial<PrWatch>): PrWatch {
  return {
    ...current,
    ...changes,
    lastCiId: ciId,
    updatedAt: new Date().toISOString(),
  }
}

export function decidePrWatch(current: PrWatch | undefined, input: PrWatchInput): PrWatchDecision {
  if (!input.root) return { wake: false, next: null, notify: null }
  const watch = current ?? DEFAULT_WATCH

  if (!watch.enabled) return { wake: false, next: null, notify: null }
  if (watch.lastCiId === input.ciId) return { wake: false, next: null, notify: null }

  if (!input.health) {
    return {
      wake: true,
      next: stamped(watch, input.ciId, { status: 'green', attempts: 0 }),
      notify: watch.status === 'green' ? null : 'green',
    }
  }
  if (watch.status === 'paused') {
    return { wake: false, next: stamped(watch, input.ciId, {}), notify: null }
  }
  if (watch.attempts >= MAX_AUTO_FIXES) {
    return {
      wake: false,
      next: stamped(watch, input.ciId, { status: 'paused' }),
      notify: 'paused',
    }
  }

  return {
    wake: true,
    next: stamped(watch, input.ciId, { status: 'fixing', attempts: watch.attempts + 1 }),
    notify: null,
  }
}

type WatchableResource = { provider: string; kind?: string; watch?: PrWatch }

/** Linked GitHub pull requests show the default watch, so clients know the server has one. */
export function withPrWatchDefaults<T extends WatchableResource>(resources: T[]): T[] {
  return resources.map((resource) =>
    resource.provider === 'github' && resource.kind !== 'issue' && !resource.watch
      ? { ...resource, watch: DEFAULT_WATCH }
      : resource,
  )
}
