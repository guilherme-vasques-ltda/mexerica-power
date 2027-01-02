import { withShare } from './binding-access'
import { call } from './client'

import type {
  TailscaleDevice,
  TailscaleOAuthClient,
} from '../../shared/types/infra-integrations.ts'
import type { BindingShare } from './binding-access'

export async function listTailscaleClients(teamId: string): Promise<TailscaleOAuthClient[]> {
  const data = await call<{ clients: TailscaleOAuthClient[] }>(
    'GET',
    `/teams/${teamId}/tailscale-clients`,
  )

  return data.clients ?? []
}

export async function bindTailscaleClient(
  teamId: string,
  label: string,
  clientId: string,
  clientSecret: string | null,
  federated?: boolean,
  share?: BindingShare,
): Promise<TailscaleOAuthClient> {
  return call<TailscaleOAuthClient>(
    'POST',
    `/teams/${teamId}/tailscale-clients`,
    withShare(
      federated ? { label, clientId, federated: true } : { label, clientId, clientSecret },
      share,
    ),
    { retry: false },
  )
}

export async function unbindTailscaleClient(teamId: string, clientId: string): Promise<void> {
  await call<void>('DELETE', `/teams/${teamId}/tailscale-clients/${clientId}`, undefined, {
    retry: false,
  })
}

export async function listTailscaleDevices(
  teamId: string,
  clientId: string,
): Promise<TailscaleDevice[]> {
  const data = await call<{ devices: TailscaleDevice[] }>(
    'GET',
    `/teams/${teamId}/tailscale-clients/${clientId}/devices`,
  )

  return data.devices ?? []
}

export async function setTailscaleSandboxAccess(
  teamId: string,
  clientId: string,
  enabled: boolean,
  tag: string,
): Promise<TailscaleOAuthClient> {
  return call<TailscaleOAuthClient>(
    'PUT',
    `/teams/${teamId}/tailscale-clients/${clientId}/sandbox-access`,
    { enabled, tag },
    { retry: false },
  )
}

export async function generateTailscaleAclSnippet(
  teamId: string,
  clientId: string,
  targetTag: string,
  sshUsers: string[],
  recorderTag?: string,
): Promise<string> {
  const data = await call<{ snippet: string }>(
    'POST',
    `/teams/${teamId}/tailscale-clients/${clientId}/acl-snippet`,
    { targetTag, sshUsers, recorderTag },
    { retry: false },
  )

  return data.snippet
}
