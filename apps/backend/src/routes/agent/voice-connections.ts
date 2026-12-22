import { teamMcpServers } from '@/lib/mcp/team-servers'
import { catalogConnectionsForAgent } from '@/mexerica/composio-catalog-prompt'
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

/** What is connected to the Bot of a call now, by name only: no id, address or account. */
export async function voiceConnections(
  { userId, sessionId }: VoiceCall,
  teamId: string,
): Promise<Connected> {
  const agent = { userId, sessionId }
  const [access, options, catalog] = await Promise.all([
    getAgentCredentialAccess(agent, teamId),
    getAgentCredentialOptions(teamId, userId),
    catalogConnectionsForAgent(agent, teamId).catch(() => []),
  ])
  const selected = selectAgentCredentials(access, options)
  const services = Object.entries(SERVICE).flatMap(([key, name]) =>
    selected[key as keyof SelectedAgentCredentials].length > 0 ? [name] : [],
  )
  const servers = await teamMcpServers()
    .find({ teamId }, { projection: { name: 1 } })
    .toArray()
  const given = new Set(access.mcpServerIds)
  const named = (on: boolean) =>
    servers.filter(({ _id }) => given.has(_id.toHexString()) === on).map(({ name }) => name)

  return {
    connections: [
      ...new Set([...services, ...named(true), ...catalog.map((item) => item.service)]),
    ],
    missing: named(false),
  }
}
