import { cfBase } from './cf-dns'
import { call } from './client'

import type {
  CloudflareWorkerCronTrigger,
  CloudflareWorkerDeployment,
  CloudflareWorkerScript,
  CloudflareWorkerSettings,
} from '../../shared/types/cloudflare.ts'

export async function listCloudflareWorkers(
  teamId: string,
  accountId: string,
): Promise<CloudflareWorkerScript[]> {
  const data = await call<{ scripts: CloudflareWorkerScript[] }>(
    'GET',
    `${cfBase(teamId, accountId)}/workers/scripts`,
  )

  return data.scripts ?? []
}

export async function getCloudflareWorkerSettings(
  teamId: string,
  accountId: string,
  scriptName: string,
): Promise<CloudflareWorkerSettings> {
  return call<CloudflareWorkerSettings>(
    'GET',
    `${cfBase(teamId, accountId)}/workers/scripts/${encodeURIComponent(scriptName)}/settings`,
  )
}

export async function listCloudflareWorkerCronTriggers(
  teamId: string,
  accountId: string,
  scriptName: string,
): Promise<CloudflareWorkerCronTrigger[]> {
  const data = await call<{ schedules: CloudflareWorkerCronTrigger[] }>(
    'GET',
    `${cfBase(teamId, accountId)}/workers/scripts/${encodeURIComponent(scriptName)}/schedules`,
  )

  return data.schedules ?? []
}

export async function updateCloudflareWorkerCronTriggers(
  teamId: string,
  accountId: string,
  scriptName: string,
  crons: string[],
): Promise<CloudflareWorkerCronTrigger[]> {
  const data = await call<{ schedules: CloudflareWorkerCronTrigger[] }>(
    'PUT',
    `${cfBase(teamId, accountId)}/workers/scripts/${encodeURIComponent(scriptName)}/schedules`,
    { crons },
  )

  return data.schedules ?? []
}

export async function listCloudflareWorkerDeployments(
  teamId: string,
  accountId: string,
  scriptName: string,
): Promise<CloudflareWorkerDeployment[]> {
  const data = await call<{ deployments: CloudflareWorkerDeployment[] }>(
    'GET',
    `${cfBase(teamId, accountId)}/workers/scripts/${encodeURIComponent(scriptName)}/deployments`,
  )

  return data.deployments ?? []
}

export async function getCloudflareWorkerSubdomain(
  teamId: string,
  accountId: string,
  scriptName: string,
): Promise<boolean | null> {
  const data = await call<{ enabled: boolean | null }>(
    'GET',
    `${cfBase(teamId, accountId)}/workers/scripts/${encodeURIComponent(scriptName)}/subdomain`,
  )

  return data.enabled ?? null
}

export async function deleteCloudflareWorker(
  teamId: string,
  accountId: string,
  scriptName: string,
): Promise<void> {
  await call<void>(
    'DELETE',
    `${cfBase(teamId, accountId)}/workers/scripts/${encodeURIComponent(scriptName)}`,
  )
}
