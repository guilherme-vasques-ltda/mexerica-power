import { appendQuery, call } from './client'

import type {
  AwsCloudWatchAlarm,
  AwsCloudWatchAlarmHistoryItem,
  AwsCloudWatchMetric,
  AwsCloudWatchMetricData,
  AwsCloudWatchMetricListing,
  AwsCloudWatchMetricQuery,
} from '../../shared/types/aws-observability.ts'

export type { AwsCloudWatchMetricQuery } from '../../shared/types/aws-observability.ts'

export async function listAwsCloudWatchMetrics(
  teamId: string,
  accountId: string,
  region: string,
  namespace?: string,
  metricName?: string,
  roleId?: string,
): Promise<AwsCloudWatchMetricListing> {
  const params = new URLSearchParams()

  params.set('region', region)
  if (namespace) params.set('namespace', namespace)
  if (metricName) params.set('metricName', metricName)
  if (roleId) params.set('roleId', roleId)
  const data = await call<{ metrics?: AwsCloudWatchMetric[]; truncated?: boolean }>(
    'GET',
    `/teams/${teamId}/aws-accounts/${accountId}/cloudwatch-metrics?${params.toString()}`,
  )

  return { metrics: data.metrics ?? [], truncated: data.truncated ?? false }
}

export async function getAwsCloudWatchMetricData(
  teamId: string,
  accountId: string,
  region: string,
  query: AwsCloudWatchMetricQuery,
  roleId?: string,
): Promise<AwsCloudWatchMetricData> {
  const params = new URLSearchParams()

  params.set('region', region)
  params.set('namespace', query.namespace)
  params.set('metricName', query.metricName)
  params.set('dimensions', JSON.stringify(query.dimensions))
  params.set('stat', query.stat)
  if (query.rangeMinutes != null) params.set('rangeMinutes', String(query.rangeMinutes))
  if (roleId) params.set('roleId', roleId)

  return await call<AwsCloudWatchMetricData>(
    'GET',
    `/teams/${teamId}/aws-accounts/${accountId}/cloudwatch-metric-data?${params.toString()}`,
  )
}

export async function getAwsCloudWatchAlarmHistory(
  teamId: string,
  accountId: string,
  region: string,
  name: string,
  roleId?: string,
): Promise<AwsCloudWatchAlarmHistoryItem[]> {
  const params = new URLSearchParams()

  params.set('region', region)
  params.set('name', name)
  if (roleId) params.set('roleId', roleId)
  const data = await call<{ items: AwsCloudWatchAlarmHistoryItem[] }>(
    'GET',
    `/teams/${teamId}/aws-accounts/${accountId}/cloudwatch-alarms/history?${params.toString()}`,
  )

  return data.items ?? []
}

export async function listAwsCloudWatchAlarms(
  teamId: string,
  accountId: string,
  region?: string,
  roleId?: string,
): Promise<AwsCloudWatchAlarm[]> {
  const q = appendQuery('', { region, roleId })
  const data = await call<{ alarms: AwsCloudWatchAlarm[] }>(
    'GET',
    `/teams/${teamId}/aws-accounts/${accountId}/cloudwatch-alarms${q}`,
  )

  return data.alarms ?? []
}
