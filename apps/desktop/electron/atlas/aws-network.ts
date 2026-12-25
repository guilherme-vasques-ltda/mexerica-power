import { appendQuery, call, withAwsRole } from './client'
import { buildAtlasError } from './error.ts'

import type { Nacl, Vpc } from '../../shared/types/compute.ts'
import type { AtlasCluster } from '../../shared/types/provider-accounts.ts'

export type AwsListError = {
  region?: string
  message?: unknown
}

function messageFromAwsListError(error: AwsListError | undefined): string {
  return typeof error?.message === 'string' ? error.message : 'AWS returned an error'
}

function awsOperationFromMessage(message: string): string | undefined {
  return /\b([a-z][a-z0-9-]*:[A-Z*][A-Za-z0-9*]*)\b/.exec(message)?.[1]
}

export function buildAwsListError(resource: string, errors: AwsListError[]): Error {
  const first = errors[0]
  const message = messageFromAwsListError(first)
  const operation = errors
    .map((error) => messageFromAwsListError(error))
    .map(awsOperationFromMessage)
    .find((op): op is string => Boolean(op))

  if (operation) {
    return buildAtlasError(
      `The selected AWS role does not have permission to ${operation}.`,
      'aws_role_permission_denied',
      {
        provider: 'aws',
        operation,
        regions: errors
          .map((error) => error.region)
          .filter((region): region is string => Boolean(region)),
        upstreamMessage: message,
      },
    )
  }

  const where = first?.region ? ` in ${first.region}` : ''

  return new Error(`Cannot list ${resource}${where}: ${message}`)
}

type AwsRawVpc = {
  id: string
  region: string
  cidrBlock: string
  isDefault: boolean
  state: string
  tags?: Record<string, string>
}

function mapAwsVpc(v: AwsRawVpc): Vpc {
  return {
    id: v.id,
    name: v.tags?.Name,
    cidr: v.cidrBlock,
    region: v.region,
    state: v.state,
  }
}

export async function listAwsVpcs(
  teamId: string,
  accountId: string,
  region?: string,
  roleId?: string,
): Promise<Vpc[]> {
  const q = appendQuery('', { region, roleId })
  const data = await call<{ vpcs: AwsRawVpc[] }>(
    'GET',
    `/teams/${teamId}/aws-accounts/${accountId}/vpcs${q}`,
  )

  return (data.vpcs ?? []).map(mapAwsVpc)
}

export async function listAwsNacls(
  teamId: string,
  accountId: string,
  roleId?: string,
): Promise<Nacl[]> {
  const data = await call<{ nacls: Nacl[] }>(
    'GET',
    withAwsRole(`/teams/${teamId}/aws-accounts/${accountId}/nacls`, roleId),
  )

  return data.nacls ?? []
}

export async function listAwsClusters(
  teamId: string,
  accountId: string,
  roleId?: string,
): Promise<AtlasCluster[]> {
  const data = await call<{ clusters: AtlasCluster[] }>(
    'GET',
    withAwsRole(`/teams/${teamId}/aws-accounts/${accountId}/clusters`, roleId),
  )

  return data.clusters ?? []
}
