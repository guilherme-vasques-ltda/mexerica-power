import { createMetricsPoller } from './k8s-metrics-shared.ts'
import {
  aggregateWorkloadResources,
  getAppsApi,
  getBatchApi,
  getCoreApi,
  getMetricsClient,
  podMatchesSelector,
  podMetricsToUsageMap,
  withAuthRetry,
} from './k8s.ts'

import type { K8sWatchMetricsUpdate } from '../shared/types/watch-types.ts'
import type * as k8s from '@kubernetes/client-node'

// Workload-level (Deployment / StatefulSet / DaemonSet / ReplicaSet / Job)
// metrics. Each poll fetches the workload list + pods + pod metrics, then
// aggregates per workload using the same selector logic as the
// `list*` functions in k8s.ts. Cache is keyed by (context, kind,
// namespace/name) per subscription — the watch system's mapRow reads from here
// when a row first arrives, and the poller's onUpdates patches subsequent changes.
export type WorkloadKind = 'Deployment' | 'StatefulSet' | 'DaemonSet' | 'ReplicaSet' | 'Job'

type WorkloadSubscriber = {
  context: string
  namespace: string | null
  kind: WorkloadKind
  onUpdates: (updates: K8sWatchMetricsUpdate[]) => void
  /** The last poll's aggregate per workload rowKey; only lists workloads that exist. */
  latest: Map<string, WorkloadEntry>
}

type WorkloadEntry = {
  cpu: number | null
  memory: number | null
  cpu_request: number | null
  memory_request: number | null
  cpu_limit: number | null
  memory_limit: number | null
}

function workloadEqual(a: WorkloadEntry | undefined, b: WorkloadEntry): boolean {
  if (!a) return false

  return (
    a.cpu === b.cpu &&
    a.memory === b.memory &&
    a.cpu_request === b.cpu_request &&
    a.memory_request === b.memory_request &&
    a.cpu_limit === b.cpu_limit &&
    a.memory_limit === b.memory_limit
  )
}

// Anything with a `spec.selector` we use to match pods. All workload kinds
// share this shape, so the poller's downstream logic stays uniform.
type AnyWorkload = {
  metadata?: { namespace?: string; name?: string }
  spec?: { selector?: k8s.V1LabelSelector }
}

/** Lists one workload kind in a namespace, or in the whole cluster when it is `null`. */
export async function listWorkloads(context: string, kind: WorkloadKind, namespace: string | null) {
  switch (kind) {
    case 'Deployment': {
      const api = getAppsApi(context)

      return namespace
        ? await api.listNamespacedDeployment({ namespace })
        : await api.listDeploymentForAllNamespaces()
    }
    case 'StatefulSet': {
      const api = getAppsApi(context)

      return namespace
        ? await api.listNamespacedStatefulSet({ namespace })
        : await api.listStatefulSetForAllNamespaces()
    }
    case 'DaemonSet': {
      const api = getAppsApi(context)

      return namespace
        ? await api.listNamespacedDaemonSet({ namespace })
        : await api.listDaemonSetForAllNamespaces()
    }
    case 'ReplicaSet': {
      const api = getAppsApi(context)

      return namespace
        ? await api.listNamespacedReplicaSet({ namespace })
        : await api.listReplicaSetForAllNamespaces()
    }
    case 'Job': {
      const api = getBatchApi(context)

      return namespace
        ? await api.listNamespacedJob({ namespace })
        : await api.listJobForAllNamespaces()
    }
  }
}

async function pollWorkloadOnce(sub: WorkloadSubscriber) {
  const { context, namespace, kind } = sub
  const [workloads, podsRes, metricsRes] = await Promise.all([
    withAuthRetry(context, async (): Promise<AnyWorkload[]> => {
      const res = await listWorkloads(context, kind, namespace)

      return res.items
    }).catch(() => null),
    withAuthRetry(context, async () => {
      const api = getCoreApi(context)

      return namespace ? api.listNamespacedPod({ namespace }) : api.listPodForAllNamespaces()
    }).catch(() => null),
    withAuthRetry(context, async () => {
      const metrics = getMetricsClient(context)

      return metrics.getPodMetrics(namespace ?? undefined)
    }).catch(() => null),
  ])

  if (!workloads || !podsRes) return
  const usageByKey = podMetricsToUsageMap(metricsRes)
  const updates: K8sWatchMetricsUpdate[] = []
  const latest = new Map<string, WorkloadEntry>()

  for (const wl of workloads) {
    const ns = wl.metadata?.namespace ?? ''
    const name = wl.metadata?.name ?? ''
    const matched = podsRes.items.filter(
      (p) => p.metadata?.namespace === ns && podMatchesSelector(p, wl.spec?.selector),
    )
    const aggregate = aggregateWorkloadResources(matched, usageByKey)
    const rowKey = `${ns}/${name}`

    latest.set(rowKey, aggregate)
    if (!workloadEqual(sub.latest.get(rowKey), aggregate)) {
      updates.push({
        rowKey,
        cpu: aggregate.cpu,
        memory: aggregate.memory,
        cpu_request: aggregate.cpu_request,
        memory_request: aggregate.memory_request,
        cpu_limit: aggregate.cpu_limit,
        memory_limit: aggregate.memory_limit,
      })
    }
  }
  sub.latest = latest
  if (updates.length > 0) sub.onUpdates(updates)
}

const workloadPoller = createMetricsPoller(pollWorkloadOnce)

export function attachWorkloadMetricsSubscriber(
  context: string,
  kind: WorkloadKind,
  scopeKey: string,
  namespace: string | null,
  onUpdates: (updates: K8sWatchMetricsUpdate[]) => void,
) {
  workloadPoller.attach(scopeKey, {
    context,
    namespace,
    kind,
    onUpdates,
    latest: new Map(),
  })
}

export const detachWorkloadMetricsSubscriber = workloadPoller.detach

export function getWorkloadResourcesFor(scopeKey: string, rowKey: string): WorkloadEntry | null {
  return workloadPoller.get(scopeKey)?.latest.get(rowKey) ?? null
}
