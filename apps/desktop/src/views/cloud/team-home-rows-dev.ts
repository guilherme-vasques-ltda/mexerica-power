import { api } from '../../api'
import { t } from '../../i18n/index.ts'
import { posthogStatusLine } from '../../types/posthog'

import { connectorRow } from './team-home-bind'

import type {
  DiscordConnection,
  AsanaAccount,
  GithubInstallation,
  GitlabBinding,
  GrafanaInstance,
  JiraSite,
  LarkInstallation,
  LinearWorkspace,
  PlaudAccount,
  PosthogIntegration,
  SentryAccount,
  SlackInstallation,
  SlackLinkedChannelsSummary,
} from '../../types'
import type { IntegrationPlatformRow, OpenConnectorInfo } from './team-home-bind'

export function buildDevConnectorRows({
  teamId,
  githubInstallations,
  gitlabBindings,
  linearWorkspaces,
  jiraSites,
  asanaAccounts,
  sentryAccounts,
  posthogIntegrations,
  plaudAccounts,
  grafanaInstances,
  discordConnection,
  slackInstallation,
  slackLinkedChannels,
  larkInstallation,
  onOpenConnectorInfo,
}: {
  teamId: string
  githubInstallations: GithubInstallation[]
  gitlabBindings: GitlabBinding[]
  linearWorkspaces: LinearWorkspace[]
  jiraSites: JiraSite[]
  asanaAccounts: AsanaAccount[]
  sentryAccounts: SentryAccount[]
  posthogIntegrations: PosthogIntegration[]
  plaudAccounts: PlaudAccount[]
  grafanaInstances: GrafanaInstance[]
  discordConnection?: DiscordConnection | null
  slackInstallation: SlackInstallation | null
  slackLinkedChannels: SlackLinkedChannelsSummary | null
  larkInstallation: LarkInstallation | null
  onOpenConnectorInfo: OpenConnectorInfo
}): IntegrationPlatformRow[] {
  return [
    ...githubInstallations.map((installation) =>
      connectorRow(
        onOpenConnectorInfo,
        'github',
        String(installation.installationId),
        installation.accountLogin,
        {
          principal:
            installation.targetType === 'all' ? t('All repositories') : t('Selected repositories'),
          status: `GitHub ${installation.accountType.toLowerCase()}`,
          onDelete: () => api.atlasUnbindGithubInstallation(teamId, installation.installationId),
        },
      ),
    ),
    ...gitlabBindings.map((binding) =>
      connectorRow(
        onOpenConnectorInfo,
        'gitlab',
        binding.id,
        binding.displayName || binding.username,
        {
          principal: `${binding.hostUrl.replace(/^https?:\/\//, '')}/${binding.username}`,
          status: t('GitLab account'),
          onDelete: () => api.atlasUnbindGitlab(teamId, binding.id),
        },
      ),
    ),
    ...linearWorkspaces.map((workspace) =>
      connectorRow(
        onOpenConnectorInfo,
        'linear',
        workspace.id,
        workspace.label || workspace.workspaceName,
        {
          principal: workspace.organizationUrlKey
            ? `linear.app/${workspace.organizationUrlKey}`
            : t('Linear workspace'),
          status: t('Linear workspace'),
          onDelete: () => api.atlasUnbindLinear(teamId, workspace.id),
        },
      ),
    ),
    ...jiraSites.map((site) =>
      connectorRow(onOpenConnectorInfo, 'jira', site.id, site.label || site.siteName, {
        principal: site.siteUrl ? site.siteUrl.replace(/^https?:\/\//, '') : t('Jira site'),
        status: t('Jira site'),
        onDelete: () => api.atlasUnbindJira(teamId, site.id),
      }),
    ),
    ...asanaAccounts.map((account) =>
      connectorRow(
        onOpenConnectorInfo,
        'asana',
        account.id,
        account.label || account.accountName || account.accountGid,
        {
          principal: account.accountEmail || t('Asana account'),
          status: t('Asana account'),
          onDelete: () => api.atlasUnbindAsana(teamId, account.id),
        },
      ),
    ),
    ...sentryAccounts.map((account) =>
      connectorRow(
        onOpenConnectorInfo,
        'sentry',
        account.id,
        account.label || account.userName || account.userId,
        {
          principal: account.userEmail || t('Sentry account'),
          status: t('Sentry account'),
          onDelete: () => api.atlasUnbindSentry(teamId, account.id),
        },
      ),
    ),
    ...posthogIntegrations.map((integration) =>
      connectorRow(onOpenConnectorInfo, 'posthog', integration.id, integration.label, {
        principal: integration.userEmail || integration.apiBaseUrl.replace(/^https?:\/\//, ''),
        status: posthogStatusLine(integration),
        attention:
          integration.status === 'reconnect_required' ? t('Reconnect required') : undefined,
        onDelete: () => api.atlasUnbindPosthogIntegration(teamId, integration.id),
      }),
    ),
    ...plaudAccounts.map((account) =>
      connectorRow(onOpenConnectorInfo, 'plaud', account.id, account.label, {
        principal: account.userEmail || account.userName || t('Plaud account'),
        status: t('Plaud account'),
        onDelete: () => api.atlasUnbindPlaud(teamId, account.id),
      }),
    ),
    ...grafanaInstances.map((instance) =>
      connectorRow(onOpenConnectorInfo, 'grafana', instance.id, instance.name, {
        principal: instance.grafanaUrl,
        status: t('Grafana instance'),
        onDelete: () => api.atlasUnbindGrafanaInstance(teamId, instance.id),
      }),
    ),
    ...(discordConnection?.installation
      ? [
          connectorRow(
            onOpenConnectorInfo,
            'discord',
            discordConnection.installation.guildId,
            discordConnection.installation.guildName,
            {
              principal: discordConnection.installation.guildId,
              status: discordConnection.linkedDiscordUserId
                ? t('{n} enabled channel(s) · Account linked', {
                    n: discordConnection.channels.length,
                  })
                : t('{n} enabled channel(s) · Account not linked', {
                    n: discordConnection.channels.length,
                  }),
              onDelete: () => api.atlasDisconnectDiscord(teamId),
            },
          ),
        ]
      : []),
    ...(slackInstallation
      ? [
          connectorRow(
            onOpenConnectorInfo,
            'slack',
            slackInstallation.id,
            slackInstallation.slackTeamName,
            {
              principal: slackInstallation.slackTeamId,
              status: t('Slack workspace'),
              onDelete: () => api.atlasDisconnectSlack(teamId),
            },
          ),
        ]
      : (slackLinkedChannels?.count ?? 0) > 0
        ? [
            {
              key: 'slack:linked-channels',
              provider: 'slack' as const,
              account:
                slackLinkedChannels!.grantWorkspaces
                  .map((workspace) => workspace.name ?? workspace.id)
                  .join(', ') || t('Linked channels'),
              principal: t('{n} linked channel(s)', { n: slackLinkedChannels!.count }),
              status: t("Channels via another workspace's installation"),
              onAction: () =>
                onOpenConnectorInfo({
                  provider: 'slack',
                  connectorId: 'linked-channels',
                  name: 'Slack',
                }),
            },
          ]
        : []),
    ...(larkInstallation
      ? [
          connectorRow(
            onOpenConnectorInfo,
            'lark',
            larkInstallation.id,
            larkInstallation.tenantName ?? larkInstallation.appId,
            {
              principal: larkInstallation.appId,
              status: larkInstallation.domain === 'feishu' ? t('Feishu app') : t('Lark app'),
              onDelete: () => api.atlasDisconnectLark(teamId),
            },
          ),
        ]
      : []),
  ]
}
