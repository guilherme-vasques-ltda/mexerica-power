import { createHash } from 'node:crypto'

import { config } from '@/config'
import { bindingOwner, canEditAccess, canUseBinding, isPrivateAccess } from '@/lib/byos/access'
import { canAccessDatabaseConnection } from '@/lib/database-connections'
import { discordInstallations } from '@/lib/discord/store'
import { getMyTeams } from '@/lib/identity'
import { teamMcpServers } from '@/lib/mcp/team-servers'
import { parseObjectId } from '@/lib/objectid'
import { databaseConnections, personalCredentials, teamByosBindings } from '@/models'

import type { DatabaseEngine, PersonalCredentialProvider } from '@/models'
import type { BindingAccess } from '@/models/common'
import type { TeamByosBindings } from '@/models/team'

const personalServiceLabels = {
  github: 'GitHub',
  linear: 'Linear',
  gmail: 'Gmail',
  'google-drive': 'Google Drive',
  'google-calendar': 'Google Calendar',
  outlook: 'Outlook',
  'outlook-calendar': 'Outlook Calendar',
  onedrive: 'OneDrive',
  'microsoft-teams': 'Microsoft Teams',
} satisfies Record<PersonalCredentialProvider, string>

const teamBindings = {
  aws: ['awsRoles', 'AWS', 'roleArn'],
  gcp: ['gcpServiceAccounts', 'Google Cloud', 'projectId'],
  tencent: ['tencentAccounts', 'Tencent Cloud'],
  aliyun: ['aliyunAccounts', 'Alibaba Cloud'],
  volcengine: ['volcengineAccounts', 'Volcengine'],
  azure: ['azureAccounts', 'Azure'],
  huawei: ['huaweiAccounts', 'Huawei Cloud'],
  grafana: ['grafanaInstances', 'Grafana', 'name'],
  github: ['githubInstallations', 'GitHub', 'accountLogin'],
  gitlab: ['gitlabAccounts', 'GitLab', 'username'],
  cloudflare: ['cloudflareAccounts', 'Cloudflare', 'accountName'],
  linode: ['linodeAccounts', 'Linode'],
  hetzner: ['hetznerAccounts', 'Hetzner'],
  onprem: ['onpremClusters', 'Kubernetes'],
  betterstack: ['betterStackIntegrations', 'Better Stack'],
  'uptime-kuma': ['uptimeKumaInstances', 'Uptime Kuma'],
  tailscale: ['tailscaleClients', 'Tailscale'],
  zeabur: ['zeaburProviders', 'Zeabur'],
  linear: ['linearWorkspaces', 'Linear'],
  jira: ['jiraSites', 'Jira'],
  asana: ['asanaAccounts', 'Asana'],
  sentry: ['sentryAccounts', 'Sentry'],
  slack: ['slackWorkspaces', 'Slack', 'slackTeamName'],
  lark: ['larkApps', 'Lark', 'tenantName'],
  vanta: ['vantaIntegrations', 'Vanta'],
  secureframe: ['secureframeIntegrations', 'Secureframe'],
  sonarqube: ['sonarqubeIntegrations', 'SonarQube'],
  notion: ['notionIntegrations', 'Notion'],
  upstash: ['upstashAccounts', 'Upstash'],
  resend: ['resendIntegrations', 'Resend'],
  trello: ['trelloIntegrations', 'Trello'],
  figma: ['figmaIntegrations', 'Figma'],
  supabase: ['supabaseIntegrations', 'Supabase'],
  vercel: ['vercelIntegrations', 'Vercel'],
  posthog: ['posthogIntegrations', 'PostHog'],
  plaud: ['plaudAccounts', 'Plaud'],
  instabox: ['instaboxAccounts', 'Instabox'],
} satisfies Record<string, [keyof TeamByosBindings, string, string?]>

const databaseLabels = {
  mongodb: 'MongoDB',
  postgresql: 'PostgreSQL',
  mysql: 'MySQL',
  'cloudflare-d1': 'Cloudflare D1',
} satisfies Record<DatabaseEngine, string>

/** A named Gmail account's older name: the automatic "Gmail N" becomes number N. */
export function gmailInitialName(name: string): { name?: string; number?: number } {
  const automatic = /^Gmail (\d{1,6})$/u.exec(name)

  return automatic ? { number: Number(automatic[1]) } : { name }
}

export function personalNameSource(service: string, userId: string) {
  const label = Object.hasOwn(personalServiceLabels, service)
    ? personalServiceLabels[service as keyof typeof personalServiceLabels]
    : undefined

  if (!label) return undefined

  return {
    label,
    load: async () =>
      (
        await personalCredentials()
          .find(
            { userId, provider: service as keyof typeof personalServiceLabels },
            { projection: { login: 1, createdAt: 1, composioAccountId: 1, mexericaGmailName: 1 } },
          )
          .toArray()
      ).map(({ _id, login, createdAt, composioAccountId, mexericaGmailName }) => ({
        id: _id.toHexString(),
        createdAt,
        fallback: login || label,
        ...(mexericaGmailName && service === 'gmail' && config.byos.mexericaGmailGeneric
          ? { initial: gmailInitialName(mexericaGmailName) }
          : {}),
        ...(composioAccountId && (!login || login === 'Google account')
          ? { identity: createHash('sha256').update(composioAccountId).digest('hex') }
          : {}),
        visible: true,
        editable: true,
      })),
  }
}

export function ownerNameSource(
  service: string,
  userId: string,
  viewTeam?: { id: string; label: string },
) {
  const personal = personalNameSource(service, userId)

  if (!viewTeam && (!personal || !Object.hasOwn(teamBindings, service))) return personal
  const label = viewTeam?.label ?? personal?.label

  if (!label) return undefined

  return {
    label,
    load: async () => {
      const [rows, teams] = await Promise.all([personal?.load() ?? [], getMyTeams(userId)])
      const teamIds = new Set(teams.filter(({ role }) => role !== undefined).map(({ id }) => id))
      const bindings = await Promise.all(
        teams.map(async ({ id, role }) => {
          if (!role) return []
          const source = teamNameSource(service, id, userId, role, true)

          return (
            (await source?.load())?.map((row) => ({
              ...row,
              storageId: `team:${id}:${row.id}`,
              visible: row.visible && id === viewTeam?.id,
              editable: row.editable && id === viewTeam?.id,
            })) ?? []
          )
        }),
      )

      return {
        teamIds,
        rows: [
          ...rows.map((row) => ({
            ...row,
            storageId: `personal:${row.id}`,
            visible: viewTeam === undefined,
            editable: viewTeam === undefined,
          })),
          ...bindings.flat(),
        ],
      }
    },
  }
}

export function teamNameSource(
  service: string,
  teamId: string,
  userId: string,
  role: string,
  privateSpace: boolean,
) {
  const team = parseObjectId(teamId, 'teamId')
  const admin = role === 'ADMINISTRATOR'
  const outside = (access: BindingAccess | undefined, visible: boolean) =>
    privateSpace
      ? !visible || !isPrivateAccess(access) || bindingOwner(access) !== userId
      : !(access?.memberAllowList ?? ['*']).includes('*')

  if (service === 'discord') {
    return {
      label: 'Discord',
      load: async () =>
        (
          await discordInstallations()
            .find({ teamId, enabled: true }, { projection: { guildName: 1, createdAt: 1 } })
            .toArray()
        ).flatMap(({ _id, guildName, createdAt }) =>
          _id
            ? [
                {
                  id: _id.toHexString(),
                  createdAt,
                  fallback: guildName || 'Discord',
                  outsideSpace: privateSpace,
                  visible: !privateSpace,
                  editable: !privateSpace && admin,
                },
              ]
            : [],
        ),
    }
  }

  const engine = service.slice('database-'.length) as keyof typeof databaseLabels

  if (service.startsWith('database-') && Object.hasOwn(databaseLabels, engine)) {
    const label = databaseLabels[engine]

    return {
      label,
      load: async () =>
        (
          await databaseConnections()
            .find({ teamId: team, engine }, { projection: { createdAt: 1, name: 1, access: 1 } })
            .toArray()
        ).map(({ _id, createdAt, name, access }) => {
          const visible = canAccessDatabaseConnection(access, userId, role)

          return {
            id: _id.toHexString(),
            createdAt,
            fallback: name || label,
            outsideSpace: outside(access, visible),
            visible,
            editable: admin,
          }
        }),
    }
  }

  if (!Object.hasOwn(teamBindings, service)) return undefined

  const [field, label, labelField = 'label'] = teamBindings[service as keyof typeof teamBindings]

  return {
    label,
    load: async () => {
      const doc = await teamByosBindings().findOne(
        { _id: team },
        {
          projection: {
            [`${field}.id`]: 1,
            [`${field}.createdAt`]: 1,
            [`${field}.access`]: 1,
            [`${field}.${labelField}`]: 1,
          },
        },
      )

      return (doc?.[field] ?? []).flatMap((binding) => {
        if (!binding?.id || !(binding.createdAt instanceof Date)) return []
        const access = 'access' in binding ? binding.access : undefined
        const fallback: unknown = Reflect.get(binding, labelField)
        const visible = canUseBinding(access, userId, role)

        return [
          {
            id: binding.id.toHexString(),
            createdAt: binding.createdAt,
            fallback: typeof fallback === 'string' && fallback ? fallback : label,
            outsideSpace: outside(access, visible),
            visible,
            editable: canEditAccess(access, userId, role),
          },
        ]
      })
    },
  }
}

export function mcpNameSource(teamId: string) {
  return {
    label: 'MCP',
    load: async () =>
      (
        await teamMcpServers()
          .find({ teamId }, { projection: { name: 1, createdAt: 1 } })
          .toArray()
      ).map(({ _id, createdAt, name }) => ({
        id: _id.toHexString(),
        createdAt,
        fallback: name,
        visible: true,
        editable: true,
      })),
  }
}
