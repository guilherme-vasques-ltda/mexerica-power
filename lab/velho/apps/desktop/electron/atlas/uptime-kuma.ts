import { withShare } from './binding-access'
import { call } from './client'

import type {
  UptimeKumaInstance,
  UptimeKumaMonitor,
} from '../../shared/types/infra-integrations.ts'
import type { BindingShare } from './binding-access'

export async function listUptimeKumaInstances(teamId: string): Promise<UptimeKumaInstance[]> {
  const data = await call<{ instances: UptimeKumaInstance[] }>(
    'GET',
    `/teams/${teamId}/uptime-kuma-instances`,
  )

  return data.instances ?? []
}

export async function bindUptimeKumaInstance(
  teamId: string,
  input: {
    label: string
    baseUrl: string
    username?: string | null
    password?: string | null
    authToken?: string | null
  },
  share?: BindingShare,
): Promise<UptimeKumaInstance> {
  return call<UptimeKumaInstance>(
    'POST',
    `/teams/${teamId}/uptime-kuma-instances`,
    withShare(
      {
        label: input.label,
        baseUrl: input.baseUrl,
        ...(input.username ? { username: input.username } : {}),
        ...(input.password ? { password: input.password } : {}),
        ...(input.authToken ? { authToken: input.authToken } : {}),
      },
      share,
    ),
    { retry: false },
  )
}

export async function unbindUptimeKumaInstance(teamId: string, instanceId: string): Promise<void> {
  await call<void>('DELETE', `/teams/${teamId}/uptime-kuma-instances/${instanceId}`, undefined, {
    retry: false,
  })
}

export async function listUptimeKumaMonitors(
  teamId: string,
  instanceId: string,
): Promise<UptimeKumaMonitor[]> {
  const data = await call<{ monitors: UptimeKumaMonitor[] }>(
    'GET',
    `/teams/${teamId}/uptime-kuma-instances/${instanceId}/monitors`,
  )

  return data.monitors ?? []
}
