import { call, callText } from './client'

import type {
  OnpremCluster,
  OnpremClusterAccess,
  OnpremClusterConnection,
  OnpremClusterInstall,
} from '../../shared/types/onprem-git.ts'

export async function listOnpremClusters(
  teamId: string,
): Promise<{ clusters: OnpremCluster[]; relayConfigured: boolean }> {
  return call<{ clusters: OnpremCluster[]; relayConfigured: boolean }>(
    'GET',
    `/teams/${teamId}/onprem-clusters`,
  )
}

export async function enrolOnpremCluster(
  teamId: string,
  label: string,
): Promise<{ cluster: OnpremCluster; install: OnpremClusterInstall }> {
  return call<{ cluster: OnpremCluster; install: OnpremClusterInstall }>(
    'POST',
    `/teams/${teamId}/onprem-clusters`,
    { label },
  )
}

export async function onpremClusterConnection(
  teamId: string,
  clusterId: string,
): Promise<OnpremClusterConnection> {
  return call<OnpremClusterConnection>(
    'GET',
    `/teams/${teamId}/onprem-clusters/${clusterId}/connection`,
  )
}

export async function onpremClusterAccess(
  teamId: string,
  clusterId: string,
): Promise<OnpremClusterAccess> {
  return call<OnpremClusterAccess>('GET', `/teams/${teamId}/onprem-clusters/${clusterId}/access`)
}

export async function getOnpremClusterKubeconfig(
  teamId: string,
  clusterId: string,
): Promise<string> {
  return callText('GET', `/teams/${teamId}/onprem-clusters/${clusterId}/kubeconfig`)
}

export async function setOnpremClusterKubeconfig(
  teamId: string,
  clusterId: string,
  kubeconfig: string,
): Promise<{ cluster: OnpremCluster }> {
  return call<{ cluster: OnpremCluster }>(
    'PUT',
    `/teams/${teamId}/onprem-clusters/${clusterId}/kubeconfig`,
    { kubeconfig },
  )
}

export async function deleteOnpremCluster(teamId: string, clusterId: string): Promise<void> {
  await call<void>('DELETE', `/teams/${teamId}/onprem-clusters/${clusterId}`)
}
