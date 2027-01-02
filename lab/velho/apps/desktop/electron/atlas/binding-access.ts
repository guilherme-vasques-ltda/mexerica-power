import { call } from './client'

import type { BindingAccess } from '../../shared/types/k8s-core.ts'
import type { AtlasTeam } from '../../src/types/team.ts'

/** The binding collections whose member list is edited through the generic routes. */
const COLLECTIONS = new Set([
  'aliyun-accounts',
  'azure-accounts',
  'betterstack-integrations',
  'huawei-accounts',
  'tencent-accounts',
  'upstash-accounts',
  'volcengine-accounts',
  'asana-accounts',
  'cloudflare-accounts',
  'figma-integrations',
  'supabase-integrations',
  'vercel-integrations',
  'canva-integrations',
  'github-installations',
  'gitlab-bindings',
  'grafana-instances',
  'hetzner-accounts',
  'jira-sites',
  'linear-workspaces',
  'linode-accounts',
  'notion-integrations',
  'onprem-clusters',
  'resend-integrations',
  'secureframe-integrations',
  'sentry-accounts',
  'sonarqube-integrations',
  'tailscale-clients',
  'uptime-kuma-instances',
  'vanta-integrations',
])

function accessPath(teamId: string, collection: string, bindingId: string): string {
  if (!COLLECTIONS.has(collection) || !/^[\w-]{1,64}$/u.test(bindingId)) {
    throw new Error(`Unknown binding ${collection}/${bindingId}`)
  }
  // On-prem clusters use /access for what the cluster credential can do.
  const leaf = collection === 'onprem-clusters' ? 'member-access' : 'access'

  return `/teams/${teamId}/${collection}/${encodeURIComponent(bindingId)}/${leaf}`
}

export async function getBindingAccess(
  teamId: string,
  collection: string,
  bindingId: string,
): Promise<BindingAccess> {
  return call<BindingAccess>('GET', accessPath(teamId, collection, bindingId))
}

export async function updateBindingAccess(
  teamId: string,
  collection: string,
  bindingId: string,
  access: Pick<BindingAccess, 'memberAllowList'>,
): Promise<BindingAccess> {
  return call<BindingAccess>('PUT', accessPath(teamId, collection, bindingId), access)
}

/** Whether bindings connected from now on start shared with the whole team. */
export async function setTeamBindingShareDefault(
  teamId: string,
  share: 'private' | 'team',
): Promise<AtlasTeam> {
  return call<AtlasTeam>(
    'PUT',
    `/teams/${teamId}/binding-share-default`,
    { share },
    { retry: false },
  )
}

/** Who the member connecting a binding shares it with. */
export type BindingShare = { mode: 'private' | 'team' | 'members'; memberIds: string[] }

/** A bind request's body with the member's share choice, when they made one. */
export function withShare<T extends object>(body: T, share?: BindingShare): T {
  return share ? { ...body, share } : body
}
