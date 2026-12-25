import { appendQuery, call, withGcpServiceAccount } from './client'

import type {
  GcpMetricDescriptor,
  GcpMetricTimeSeriesQuery,
  GcpMetricTimeSeriesResult,
  GcpMonitoringDashboard,
  GcpMonitoringDashboardQueryResult,
  GcpMonitoringDashboardSummary,
  GcpMonitoringDashboardWidgetQuery,
} from '../../shared/types/gcp.ts'

export type {
  GcpMetricTimeSeriesQuery,
  GcpMonitoringDashboardWidgetQuery,
} from '../../shared/types/gcp.ts'

export async function listGcpMetricDescriptors(
  teamId: string,
  projectId: string,
  serviceAccountId?: string,
): Promise<GcpMetricDescriptor[]> {
  const data = await call<{ descriptors: GcpMetricDescriptor[] }>(
    'GET',
    withGcpServiceAccount(
      `/teams/${teamId}/gcp-projects/${projectId}/monitoring/metric-descriptors`,
      serviceAccountId,
    ),
    undefined,
    // Keep the client budget above the backend's paginated GCP request budget.
    { timeoutMs: 210_000 },
  )

  return data.descriptors ?? []
}

export async function queryGcpMetricTimeSeries(
  teamId: string,
  projectId: string,
  query: GcpMetricTimeSeriesQuery,
  serviceAccountId?: string,
): Promise<GcpMetricTimeSeriesResult> {
  const data = await call<GcpMetricTimeSeriesResult>(
    'GET',
    appendQuery(`/teams/${teamId}/gcp-projects/${projectId}/monitoring/timeseries`, {
      serviceAccountId,
      metricType: query.metricType,
      startMs: query.startMs,
      endMs: query.endMs,
      alignmentSec: query.alignmentSec,
      aligner: query.aligner,
      reducer: query.reducer,
      groupBy: query.groupBy,
    }),
    undefined,
    // The backend may fetch up to four sequential GCP pages at 45s each.
    { timeoutMs: 210_000 },
  )

  return { series: data.series ?? [], truncated: data.truncated }
}

export async function listGcpMonitoringDashboards(
  teamId: string,
  projectId: string,
  serviceAccountId?: string,
): Promise<GcpMonitoringDashboardSummary[]> {
  const data = await call<{ dashboards: GcpMonitoringDashboardSummary[] }>(
    'GET',
    withGcpServiceAccount(
      `/teams/${teamId}/gcp-projects/${projectId}/monitoring/dashboards`,
      serviceAccountId,
    ),
  )

  return data.dashboards ?? []
}

export async function getGcpMonitoringDashboard(
  teamId: string,
  projectId: string,
  dashboardId: string,
  serviceAccountId?: string,
): Promise<GcpMonitoringDashboard> {
  return call<GcpMonitoringDashboard>(
    'GET',
    withGcpServiceAccount(
      `/teams/${teamId}/gcp-projects/${projectId}/monitoring/dashboards/${encodeURIComponent(dashboardId)}`,
      serviceAccountId,
    ),
  )
}

export async function queryGcpMonitoringDashboardWidget(
  teamId: string,
  projectId: string,
  dashboardId: string,
  widgetRef: string,
  query: GcpMonitoringDashboardWidgetQuery,
  serviceAccountId?: string,
): Promise<GcpMonitoringDashboardQueryResult> {
  return call<GcpMonitoringDashboardQueryResult>(
    'POST',
    withGcpServiceAccount(
      `/teams/${teamId}/gcp-projects/${projectId}/monitoring/dashboards/${encodeURIComponent(dashboardId)}/widgets/${encodeURIComponent(widgetRef)}/query`,
      serviceAccountId,
    ),
    query,
    { retry: true, timeoutMs: 210_000 },
  )
}
