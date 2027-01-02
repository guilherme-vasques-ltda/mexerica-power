import { call } from './client'

import type {
  AwsOidcInfo,
  AzureAccount,
  AzureOidcInfo,
  AzureRoleAssignment,
} from '../../shared/types/provider-accounts.ts'

type AzureAccountResponse = {
  accountId: string
  label: string
  tenantId: string
  clientId: string
  subscriptionId: string
  createdAt?: string
  purpose?: 'permission-admin' | null
}

export async function listAzureAccounts(teamId: string): Promise<AzureAccount[]> {
  const data = await call<{ accounts: AzureAccountResponse[] }>(
    'GET',
    `/teams/${teamId}/azure-accounts`,
  )

  return (data.accounts ?? []).map((a) => ({
    id: a.accountId,
    label: a.label,
    tenantId: a.tenantId,
    clientId: a.clientId,
    subscriptionId: a.subscriptionId,
    createdAt: a.createdAt,
    purpose: a.purpose ?? null,
  }))
}

export async function getAzureOidcInfo(teamId: string): Promise<AzureOidcInfo> {
  return call<AzureOidcInfo>('GET', `/teams/${teamId}/azure-accounts/oidc-info`)
}

export async function getAwsOidcInfo(teamId: string): Promise<AwsOidcInfo> {
  return call<AwsOidcInfo>('GET', `/teams/${teamId}/aws-accounts/oidc-info`)
}

export async function bindAzureAccount(
  teamId: string,
  label: string,
  tenantId: string,
  clientId: string,
  subscriptionId: string,
): Promise<AzureAccount> {
  const a = await call<AzureAccountResponse>(
    'POST',
    `/teams/${teamId}/azure-accounts`,
    { label, tenantId, clientId, subscriptionId },
    // Bind verifies the app is assumable + can read the subscription before
    // storing — give it sweep-level headroom so a slow route doesn't abort it.
    { retry: false, timeoutMs: 30_000 },
  )

  return {
    id: a.accountId,
    label: a.label,
    tenantId: a.tenantId,
    clientId: a.clientId,
    subscriptionId: a.subscriptionId,
    createdAt: a.createdAt,
    purpose: a.purpose ?? null,
  }
}

export async function unbindAzureAccount(teamId: string, accountId: string): Promise<void> {
  await call<void>('DELETE', `/teams/${teamId}/azure-accounts/${accountId}`, undefined, {
    retry: false,
  })
}

export async function listAzureRoleAssignments(
  teamId: string,
  accountId: string,
): Promise<AzureRoleAssignment[]> {
  const data = await call<{ assignments: AzureRoleAssignment[] }>(
    'GET',
    `/teams/${teamId}/azure-accounts/${accountId}/role-assignments`,
  )

  return data.assignments ?? []
}
