import { appendQuery, call, withAwsRole } from './client'

import type {
  AwsEcsCluster,
  AwsEcsClusterMetricsResponse,
  AwsEcsContainerInstance,
  AwsEcsService,
  AwsEcsTask,
} from '../../shared/types/aws-compute.ts'
import type { AwsCfnStack } from '../../shared/types/aws-observability.ts'
import type { AwsEc2Instance } from '../../shared/types/compute.ts'

export async function listAwsEc2Instances(
  teamId: string,
  accountId: string,
  region?: string,
  roleId?: string,
): Promise<AwsEc2Instance[]> {
  const q = appendQuery('', { region, roleId })
  const data = await call<{ instances: AwsEc2Instance[] }>(
    'GET',
    `/teams/${teamId}/aws-accounts/${accountId}/ec2-instances${q}`,
  )

  return data.instances ?? []
}

export async function listAwsEcsClusters(
  teamId: string,
  accountId: string,
  region?: string,
  roleId?: string,
): Promise<AwsEcsCluster[]> {
  const q = appendQuery('', { region, roleId })
  const data = await call<{ clusters: AwsEcsCluster[] }>(
    'GET',
    `/teams/${teamId}/aws-accounts/${accountId}/ecs-clusters${q}`,
  )

  return data.clusters ?? []
}

function ecsClusterScopePath(
  teamId: string,
  accountId: string,
  region: string,
  clusterName: string,
): string {
  return `/teams/${teamId}/aws-accounts/${accountId}/ecs-clusters/${encodeURIComponent(region)}/${encodeURIComponent(clusterName)}`
}

export async function listAwsEcsServices(
  teamId: string,
  accountId: string,
  region: string,
  clusterName: string,
  roleId?: string,
): Promise<AwsEcsService[]> {
  const data = await call<{ services: AwsEcsService[] }>(
    'GET',
    withAwsRole(`${ecsClusterScopePath(teamId, accountId, region, clusterName)}/services`, roleId),
  )

  return data.services ?? []
}

export async function listAwsEcsTasks(
  teamId: string,
  accountId: string,
  region: string,
  clusterName: string,
  desiredStatus?: 'RUNNING' | 'STOPPED',
  roleId?: string,
): Promise<AwsEcsTask[]> {
  const q = appendQuery('', { desiredStatus, roleId })
  const data = await call<{ tasks: AwsEcsTask[] }>(
    'GET',
    `${ecsClusterScopePath(teamId, accountId, region, clusterName)}/tasks${q}`,
  )

  return data.tasks ?? []
}

export async function listAwsEcsContainerInstances(
  teamId: string,
  accountId: string,
  region: string,
  clusterName: string,
  roleId?: string,
): Promise<AwsEcsContainerInstance[]> {
  const data = await call<{ instances: AwsEcsContainerInstance[] }>(
    'GET',
    withAwsRole(
      `${ecsClusterScopePath(teamId, accountId, region, clusterName)}/container-instances`,
      roleId,
    ),
  )

  return data.instances ?? []
}

export async function getAwsEcsClusterMetrics(
  teamId: string,
  accountId: string,
  region: string,
  clusterName: string,
  rangeMinutes?: number,
  roleId?: string,
): Promise<AwsEcsClusterMetricsResponse> {
  const q = appendQuery('', { rangeMinutes, roleId })

  return call<AwsEcsClusterMetricsResponse>(
    'GET',
    `${ecsClusterScopePath(teamId, accountId, region, clusterName)}/metrics${q}`,
  )
}

export async function listAwsCfnStacks(
  teamId: string,
  accountId: string,
  region?: string,
  roleId?: string,
): Promise<AwsCfnStack[]> {
  const q = appendQuery('', { region, roleId })
  const data = await call<{ stacks: AwsCfnStack[] }>(
    'GET',
    `/teams/${teamId}/aws-accounts/${accountId}/cfn-stacks${q}`,
  )

  return data.stacks ?? []
}
