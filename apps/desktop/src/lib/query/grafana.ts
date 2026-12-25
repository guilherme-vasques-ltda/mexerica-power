import { useQuery } from '@tanstack/react-query'

import { api } from '../../api'
import { getDashboard, listAlertRules, listDashboards, listDatasources } from '../../grafana/client'

import { queryKeys } from './keys'
import { useTabPollMs } from './tabQuery'

import type { GrafanaTarget } from '../../grafana/client'

/** The Grafana instances bound to a team. */
export function useGrafanaInstances(teamId: string) {
  return useQuery({
    queryKey: queryKeys.grafanaInstances(teamId),
    queryFn: () => api.atlasListGrafanaInstances(teamId),
    refetchInterval: useTabPollMs(),
  })
}

export function useGrafanaDashboards(target: GrafanaTarget) {
  return useQuery({
    queryKey: queryKeys.grafana(target.teamId, target.instanceId, 'dashboards'),
    queryFn: () => listDashboards(target),
    refetchInterval: useTabPollMs(),
  })
}

export function useGrafanaAlertRules(target: GrafanaTarget) {
  return useQuery({
    queryKey: queryKeys.grafana(target.teamId, target.instanceId, 'alert-rules'),
    queryFn: () => listAlertRules(target),
    refetchInterval: useTabPollMs(),
  })
}

export function useGrafanaDatasources(target: GrafanaTarget) {
  return useQuery({
    queryKey: queryKeys.grafana(target.teamId, target.instanceId, 'datasources'),
    queryFn: () => listDatasources(target),
    refetchInterval: useTabPollMs(),
  })
}

/** A dashboard's definition, polled so panels someone else (e.g. the agent) adds appear on their
 *  own. An unchanged definition keeps its identity, so polling alone never re-runs panel queries. */
export function useGrafanaDashboardDefinition(target: GrafanaTarget, uid: string) {
  return useQuery({
    queryKey: queryKeys.grafana(target.teamId, target.instanceId, 'dashboard', uid),
    queryFn: () => getDashboard(target, uid),
    refetchInterval: useTabPollMs(),
  })
}
