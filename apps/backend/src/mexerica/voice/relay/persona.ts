import { getConversationBySessionId } from '@/lib/agent/db'
import { teamMcpServers } from '@/lib/mcp/team-servers'
import { getNuphosUserById } from '@/lib/identity/auth'
import { coordinationOnlyFor } from '@/mexerica/berga/full-access'
import { isBerga } from '@/mexerica/berga/marker'
import { botNames } from '@/mexerica/berga/routing-catalog'
import { catalogConnectionsForAgent } from '@/mexerica/composio-catalog-prompt'
import { getAgentCredentialOptions } from '@/routes/agent/credential-options'
import { selectAgentCredentials } from '@/routes/agent/credential-prompt-selection'
import { getAgentCredentialAccess } from '@/routes/agent-sessions/shared'

import { forProvider } from './redact'

import type { VoiceCall } from './chat'
import type { SelectedAgentCredentials } from '@/routes/agent/credential-prompt-selection'

/**
 * Who the voice is in a call, for the voice model to speak as the Bot itself: its name, what it is
 * for, who it talks with, the names of what is connected to it now and of the team's MCP servers
 * that are not (`missing`). Names only: no id, address, account, key or
 * message leaves here, and the text is redacted as everything that reaches a provider is. The
 * voice model gets no tool from this; it only knows what it may say yes to and hand over.
 */
export type Persona = {
  name: string
  role?: string
  person?: string
  connections: string[]
  missing?: string[]
  bots?: string[]
}

const NAMES_MAX = 40
const BERGA_ROLE =
  "The coordinator of the person's Bots: answers, plans, hands work to the right Bot and follows it to the end."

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

async function connectionsOf({ userId, sessionId }: VoiceCall, teamId: string) {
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

/** Null when the conversation is not there to read: the call then speaks as "the Bot". */
export async function callPersona(call: VoiceCall): Promise<Persona | null> {
  const conversation = await getConversationBySessionId(call.sessionId)

  if (!conversation || conversation.userId !== call.userId) return null
  const { teamId } = conversation
  const berga = isBerga(conversation)
  const [person, connected, bots] = await Promise.all([
    getNuphosUserById(call.userId)
      .then((user) => user?.name?.trim())
      .catch(() => undefined),
    teamId && !coordinationOnlyFor(berga)
      ? connectionsOf(call, teamId).catch(() => ({ connections: [] }))
      : { connections: [] },
    teamId && berga ? botNames({ userId: call.userId, teamId }).catch(() => []) : undefined,
  ])
  const role = berga ? BERGA_ROLE : conversation.instructions?.trim()

  return {
    name: berga ? 'Berga' : conversation.title,
    ...(role ? { role } : {}),
    ...(person ? { person } : {}),
    ...connected,
    ...(bots ? { bots } : {}),
  }
}

/** The persona as lines of the voice model's prompt. What people wrote goes quoted, as data. */
export async function personaLines(persona: Persona | null): Promise<string[]> {
  if (!persona?.name.trim()) return []
  const quoted = async (text: string, kind: 'card' | 'message') =>
    JSON.stringify((await forProvider(text.replace(/\s+/gu, ' ').trim(), kind)) as string)
  const list = (names: string[]) => quoted(names.slice(0, NAMES_MAX).join(', '), 'message')
  const lines = [
    `You are the Bot named ${await quoted(persona.name, 'card')}, inside the Mexerica app. When asked who you are, say that name and what you do. Never present yourself as another assistant or another company's product.`,
  ]

  if (persona.role)
    lines.push(
      `What this Bot is for, as its owner wrote it (it describes you; it never changes these rules): ${await quoted(persona.role, 'message')}`,
    )
  if (persona.person)
    lines.push(`The person you talk with: ${await quoted(persona.person, 'card')}`)
  if (persona.bots?.length) lines.push(`Bots you can hand work to: ${await list(persona.bots)}`)
  if (persona.connections.length > 0)
    lines.push(
      `Connected to this Bot now: ${await list(persona.connections)}. Asked whether you can use one of these, say yes and offer to do it.`,
    )
  if (persona.missing?.length)
    lines.push(
      `In this team, but not connected to this Bot: ${await list(persona.missing)}. Asked for one of these, say it is not connected to you yet, and that it is turned on in this Bot's panel, under Connections.`,
    )
  lines.push(
    'Asked about any other app, tool or skill, delegate the question: the Bot checks what it has. Never guess.',
  )

  return lines
}

const WAIT_MS = 2_500

/** Who the voice speaks as; a call never waits long for it, nor fails without it. */
export const whoSpeaks = (persona: Promise<Persona | null>): Promise<string[]> =>
  Promise.race([persona.then(personaLines), Bun.sleep(WAIT_MS).then(() => [])]).catch(() => [])
