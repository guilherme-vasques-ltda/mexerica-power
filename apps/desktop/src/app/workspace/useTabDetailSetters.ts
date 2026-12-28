import { useCallback } from 'react'

import { withLinearNav } from '../../lib/linearNav'

import type { UpdateWorkspaceTab } from './paneTypes'
import type {
  AwsResourceDetailRef,
  AwsS3Detail,
  CloudflareResourceDetailRef,
  LinearNavState,
  NuphosDashboardRef,
} from '../../lib/appRoutes'
import type { DetailTarget } from '../../views/DetailView'

/** Both closed, or the same detail as `equal` tells it. */
function sameDetail<T>(a: T | null, b: T | null, equal: (a: T, b: T) => boolean): boolean {
  return a === null || b === null ? a === b : equal(a, b)
}

export function useTabDetailSetters(tabId: string, updateTab: UpdateWorkspaceTab) {
  const setTarget = useCallback(
    (target: DetailTarget | null) => {
      updateTab(tabId, (cur) => (cur.target === target ? cur : { ...cur, target }))
    },
    [tabId, updateTab],
  )
  const setS3Detail = useCallback(
    (s3Detail: AwsS3Detail | null) => {
      updateTab(tabId, (cur) =>
        sameDetail(
          cur.s3Detail,
          s3Detail,
          (a, b) => a.bucket === b.bucket && a.region === b.region && a.prefix === b.prefix,
        )
          ? cur
          : { ...cur, s3Detail },
      )
    },
    [tabId, updateTab],
  )
  const setAwsDetail = useCallback(
    (awsDetail: AwsResourceDetailRef | null) => {
      updateTab(tabId, (cur) =>
        sameDetail(
          cur.awsDetail ?? null,
          awsDetail,
          (a, b) => a.kind === b.kind && a.name === b.name && a.region === b.region,
        )
          ? cur
          : { ...cur, awsDetail },
      )
    },
    [tabId, updateTab],
  )
  const setArchitectureDetail = useCallback(
    (architectureDetail: { diagramId: string; diagramName: string } | null) => {
      updateTab(tabId, (cur) => ({ ...cur, architectureDetail }))
    },
    [tabId, updateTab],
  )
  const setDesignDetail = useCallback(
    (designDetail: { designId: string; designName: string } | null) => {
      updateTab(tabId, (cur) => ({ ...cur, designDetail }))
    },
    [tabId, updateTab],
  )
  const setNuphosDashboard = useCallback(
    (nuphosDashboard: NuphosDashboardRef | null) => {
      updateTab(tabId, (cur) =>
        // Same-check: the view re-reports on every dashboard-list reload, and a
        // no-op tab update per poll would churn every consumer of tab state.
        sameDetail(
          cur.nuphosDashboard ?? null,
          nuphosDashboard,
          (a, b) =>
            a.dashboardId === b.dashboardId &&
            a.dashboardName === b.dashboardName &&
            JSON.stringify(a.viewRange) === JSON.stringify(b.viewRange),
        )
          ? cur
          : { ...cur, nuphosDashboard },
      )
    },
    [tabId, updateTab],
  )
  const setNuphosDashboards = useCallback(
    (nuphosDashboards: { id: string; name: string }[]) => {
      updateTab(tabId, (cur) => {
        const a = cur.nuphosDashboards
        const same =
          a?.length === nuphosDashboards.length &&
          a.every((d, i) => d.id === nuphosDashboards[i].id && d.name === nuphosDashboards[i].name)

        return same ? cur : { ...cur, nuphosDashboards }
      })
    },
    [tabId, updateTab],
  )
  const setLinearNav = useCallback(
    (linearNav: LinearNavState) => {
      updateTab(tabId, (cur) => withLinearNav(cur, linearNav))
    },
    [tabId, updateTab],
  )
  const setCloudflareDetail = useCallback(
    (cloudflareDetail: CloudflareResourceDetailRef | null) => {
      updateTab(tabId, (cur) =>
        sameDetail(
          cur.cloudflareDetail ?? null,
          cloudflareDetail,
          (a, b) =>
            a.kind === b.kind &&
            a.name === b.name &&
            (a.id ?? null) === (b.id ?? null) &&
            (a.prefix ?? null) === (b.prefix ?? null),
        )
          ? cur
          : { ...cur, cloudflareDetail },
      )
    },
    [tabId, updateTab],
  )

  return {
    setTarget,
    setS3Detail,
    setAwsDetail,
    setArchitectureDetail,
    setDesignDetail,
    setNuphosDashboard,
    setNuphosDashboards,
    setLinearNav,
    setCloudflareDetail,
  }
}
