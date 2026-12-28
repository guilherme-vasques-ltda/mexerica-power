import { ObjectId } from 'mongodb'

import { credentialSourceOf } from '@/lib/agent/db'
import { teamMcpServers } from '@/lib/mcp/team-servers'
import {
  catalogConnectionsForAgent,
  catalogServicesNotGiven,
} from '@/mexerica/composio-catalog-prompt'
import { queryServerBoundary } from '@/mexerica/mcp-query-profile'
import { getAgentCredentialAccess } from '@/routes/agent-sessions/shared'

import { getAgentCredentialOptions } from './credential-options'
import { selectAgentCredentials } from './credential-prompt-selection'

import type { SelectedAgentCredentials } from './credential-prompt-selection'
import type { Connected } from '@/mexerica/voice/relay/app-side'
import type { VoiceCall } from '@/mexerica/voice/relay/chat'

/** The services people know, by where the selection keeps them; a new one does not compile unnamed. */
const SERVICE: Record<keyof SelectedAgentCredentials, string> = {
  awsRoles: 'AWS',
  gcpServiceAccounts: 'Google Cloud',
  linodeAccounts: 'Linode',
  hetznerAccounts: 'Hetzner',
  tencentAccounts: 'Tencent Cloud',
  aliyunAccounts: 'Alibaba Cloud',
  volcengineAccounts: 'Volcengine',
  azureAccounts: 'Azure',
  huaweiAccounts: 'Huawei Cloud',
  onpremClusters: 'Kubernetes',
  betterStackIntegrations: 'Better Stack',
  uptimeKumaInstances: 'Uptime Kuma',
  linearWorkspaces: 'Linear',
  jiraSites: 'Jira',
  asanaAccounts: 'Asana',
  sentryAccounts: 'Sentry',
  tailscaleClients: 'Tailscale',
  zeaburProviders: 'Zeabur',
  vantaIntegrations: 'Vanta',
  secureframeIntegrations: 'Secureframe',
  resendIntegrations: 'Resend',
  trelloIntegrations: 'Trello',
  figmaIntegrations: 'Figma',
  supabaseIntegrations: 'Supabase',
  vercelIntegrations: 'Vercel',
  canvaIntegrations: 'Canva',
  posthogIntegrations: 'PostHog',
  plaudAccounts: 'Plaud',
  githubInstallations: 'GitHub',
  gitlabBindings: 'GitLab',
  grafanaInstances: 'Grafana',
  sonarqubeIntegrations: 'SonarQube',
  notionIntegrations: 'Notion',
  upstashAccounts: 'Upstash',
  cloudflareAccounts: 'Cloudflare',
  instaboxAccounts: 'Instabox',
  devices: "the person's computer",
}

/**
 * What the Bot of a call may use now, and what its owner could give it and did not, by name only:
 * no id, address or account. Both come from what the chat reads: the Bot's own selection, and the
 * options its owner is offered, so a name the owner is not shown there is not said here either.
 */
export async function voiceConnections(
  { userId, sessionId }: VoiceCall,
  teamId: string,
  plugins = { given: catalogConnectionsForAgent, notGiven: catalogServicesNotGiven },
): Promise<Connected> {
  const agent = { userId, sessionId }
  const [access, options, catalog, notGiven, source] = await Promise.all([
    getAgentCredentialAccess(agent, teamId),
    getAgentCredentialOptions(teamId, userId),
    plugins.given(agent, teamId).catch(() => null),
    plugins.notGiven(agent, teamId).catch(() => null),
    credentialSourceOf(sessionId),
  ])
  const selected = selectAgentCredentials(access, options)
  const services = (Object.keys(SERVICE) as (keyof SelectedAgentCredentials)[]).map((key) => ({
    name: SERVICE[key],
    given: selected[key].length > 0,
    // A computer given to the Bot and asleep is not one it was not given.
    offered: key !== 'devices' && (options[key]?.length ?? 0) > 0,
  }))
  const servers = await teamMcpServers()
    .find({ teamId, _id: { $in: access.mcpServerIds.map((id) => new ObjectId(id)) } })
    .toArray()
  // Given to the Bot, though one of its packs may keep it out of use now: not one to turn on.
  const chosen = new Set(source?.credentialAccess?.mcpServerIds?.map((id) => id.toLowerCase()))
  const connections = new Set([
    ...services.filter(({ given }) => given).map(({ name }) => name),
    ...servers
      .filter((server) => queryServerBoundary(server).kind !== 'blocked')
      .map(({ name }) => name),
    ...(catalog ?? []).map(({ service }) => service),
  ])
  const missing = new Set([
    ...services.filter(({ given, offered }) => offered && !given).map(({ name }) => name),
    ...(options.mcpServers ?? []).filter(({ id }) => !chosen.has(id)).map(({ name }) => name),
    ...(notGiven ?? []),
  ])
  const known = new Set([...connections].map((name) => name.toLowerCase()))

  return {
    connections: [...connections],
    missing: [...missing].filter((name) => !known.has(name.toLowerCase())),
    ...(catalog && notGiven ? {} : { pluginsUnread: true as const }),
  }
}
