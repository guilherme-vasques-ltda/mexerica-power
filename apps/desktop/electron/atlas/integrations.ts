import { withShare } from './binding-access'
import { call } from './client'

import type {
  HetznerAccount,
  LinodeAccount,
  ResendIntegration,
  UpstashAccount,
} from '../../shared/types/provider-accounts.ts'
import type { BindingShare } from './binding-access'

export async function listLinodeAccounts(teamId: string): Promise<LinodeAccount[]> {
  const data = await call<{ accounts: LinodeAccount[] }>('GET', `/teams/${teamId}/linode-accounts`)

  return data.accounts ?? []
}

export async function bindLinodeAccount(
  teamId: string,
  label: string,
  token: string,
  share?: BindingShare,
): Promise<LinodeAccount> {
  return call<LinodeAccount>(
    'POST',
    `/teams/${teamId}/linode-accounts`,
    withShare({ label, token }, share),
    { retry: false },
  )
}

export async function unbindLinodeAccount(teamId: string, accountId: string): Promise<void> {
  await call<void>('DELETE', `/teams/${teamId}/linode-accounts/${accountId}`, undefined, {
    retry: false,
  })
}

export async function listHetznerAccounts(teamId: string): Promise<HetznerAccount[]> {
  const data = await call<{ accounts: HetznerAccount[] }>(
    'GET',
    `/teams/${teamId}/hetzner-accounts`,
  )

  return data.accounts ?? []
}

export async function bindHetznerAccount(
  teamId: string,
  label: string,
  token: string,
  share?: BindingShare,
): Promise<HetznerAccount> {
  return call<HetznerAccount>(
    'POST',
    `/teams/${teamId}/hetzner-accounts`,
    withShare({ label, token }, share),
    { retry: false },
  )
}

export async function unbindHetznerAccount(teamId: string, accountId: string): Promise<void> {
  await call<void>('DELETE', `/teams/${teamId}/hetzner-accounts/${accountId}`, undefined, {
    retry: false,
  })
}

export async function listUpstashAccounts(teamId: string): Promise<UpstashAccount[]> {
  const data = await call<{ accounts: UpstashAccount[] }>(
    'GET',
    `/teams/${teamId}/upstash-accounts`,
  )

  return data.accounts ?? []
}

export async function bindUpstashAccount(
  teamId: string,
  label: string,
  email: string,
  apiKey: string,
  share?: BindingShare,
): Promise<UpstashAccount> {
  return call<UpstashAccount>(
    'POST',
    `/teams/${teamId}/upstash-accounts`,
    withShare({ label, email, apiKey }, share),
    { retry: false },
  )
}

export async function listResendIntegrations(teamId: string): Promise<ResendIntegration[]> {
  const data = await call<{ integrations: ResendIntegration[] }>(
    'GET',
    `/teams/${teamId}/resend-integrations`,
  )

  return data.integrations ?? []
}

export async function bindResendIntegration(
  teamId: string,
  label: string,
  apiKey: string,
  share?: BindingShare,
): Promise<ResendIntegration> {
  return call<ResendIntegration>(
    'POST',
    `/teams/${teamId}/resend-integrations`,
    withShare({ label, apiKey }, share),
    { retry: false },
  )
}

export async function unbindUpstashAccount(teamId: string, accountId: string): Promise<void> {
  await call<void>('DELETE', `/teams/${teamId}/upstash-accounts/${accountId}`, undefined, {
    retry: false,
  })
}

export async function unbindResendIntegration(
  teamId: string,
  integrationId: string,
): Promise<void> {
  await call<void>('DELETE', `/teams/${teamId}/resend-integrations/${integrationId}`, undefined, {
    retry: false,
  })
}
