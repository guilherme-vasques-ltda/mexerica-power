import { createMetricsPoller, shapeUsage } from './k8s-metrics-shared.ts'
import { getMetricsClient, podMetricsToUsageMap, withAuthRetry } from './k8s.ts'

import type { K8sWatchMetricsUpdate } from '../shared/types/watch-types.ts'
import type { Subscriber } from './k8s-metrics-shared.ts'

export * from './k8s-metrics-nodes.ts'
export * from './k8s-metrics-shared.ts'
export * from './k8s-metrics-workloads.ts'

type Usage = { cpu: number; memory: number }

// `latest` holds the last poll's usage per row, so it lives and dies with the
// subscription and only ever lists pods that exist.
type PodSubscriber = Subscriber & { readonly latest: Map<string, Usage> }

async function pollOnce(sub: PodSubscriber) {
  let usageMap

  try {
    usageMap = await withAuthRetry(sub.context, async () => {
      const metrics = getMetricsClient(sub.context)
      const res = await metrics.getPodMetrics(sub.namespace ?? undefined)

      return podMetricsToUsageMap(res)
    })
  } catch {
    // Metrics-server is optional; swallow and try again next tick (matches the
    // current `.catch(() => null)` pattern in listPods).
    return
  }
  const updates: K8sWatchMetricsUpdate[] = []

  for (const [rowKey, raw] of usageMap) {
    const shaped = shapeUsage(raw.cpu, raw.memory)
    const prev = sub.latest.get(rowKey)

    if (prev?.cpu !== shaped.cpu || prev.memory !== shaped.memory) {
      sub.latest.set(rowKey, shaped)
      updates.push({ rowKey, cpu: shaped.cpu, memory: shaped.memory })
    }
  }
  // Pods the poll no longer reports are gone; keep only those that exist.
  for (const rowKey of sub.latest.keys()) if (!usageMap.has(rowKey)) sub.latest.delete(rowKey)
  if (updates.length > 0) sub.onUpdates(updates)
}

const poller = createMetricsPoller(pollOnce)

export function attachMetricsSubscriber(
  context: string,
  scopeKey: string,
  namespace: string | null,
  onUpdates: (updates: K8sWatchMetricsUpdate[]) => void,
) {
  // Only one subscriber per scope today; the watch manager handles fan-out to
  // multiple windows internally.
  poller.attach(scopeKey, { context, namespace, onUpdates, latest: new Map() })
}

export const detachMetricsSubscriber = poller.detach

export function getPodUsageFor(scopeKey: string, rowKey: string): Usage | null {
  return poller.get(scopeKey)?.latest.get(rowKey) ?? null
}
