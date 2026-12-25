import { call, withAwsRole, withGcpServiceAccount } from './client'

import type {
  AwsIamPermissions,
  CloudflareIamInfo,
  GcpIamPermissions,
} from '../../shared/types/iam.ts'

export async function getAwsIamPermissions(
  teamId: string,
  accountId: string,
  roleId?: string,
): Promise<AwsIamPermissions> {
  return call<AwsIamPermissions>(
    'GET',
    withAwsRole(`/teams/${teamId}/aws-accounts/${accountId}/iam-permissions`, roleId),
  )
}

export async function getGcpIamPermissions(
  teamId: string,
  projectId: string,
  serviceAccountId?: string,
): Promise<GcpIamPermissions> {
  return call<GcpIamPermissions>(
    'GET',
    withGcpServiceAccount(
      `/teams/${teamId}/gcp-projects/${projectId}/iam-permissions`,
      serviceAccountId,
    ),
  )
}

export async function getCloudflareIamPermissions(
  teamId: string,
  accountId: string,
): Promise<CloudflareIamInfo> {
  return call<CloudflareIamInfo>(
    'GET',
    `/teams/${teamId}/cloudflare-accounts/${accountId}/iam-permissions`,
  )
}
