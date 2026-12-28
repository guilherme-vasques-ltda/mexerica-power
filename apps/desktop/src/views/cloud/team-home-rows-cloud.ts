import { api } from '../../api'
import { t } from '../../i18n/index.ts'
import { databaseEngineLabel } from '../../lib/databaseEngine'
import { isDatabaseEngineReleased } from '../../lib/databaseRelease'

import { awsRoleName, connectorRow } from './team-home-bind'

import type {
  AwsAccount,
  BetterStackIntegration,
  CloudflareAccount,
  DatabaseConnection,
  GcpProject,
  HetznerAccount,
  LinodeAccount,
  OnpremCluster,
  TailscaleOAuthClient,
  UptimeKumaInstance,
  ZeaburProvider,
} from '../../types'
import type { IntegrationPlatformRow, OpenConnectorInfo } from './team-home-bind'

export function buildCloudConnectorRows({
  teamId,
  awsAccounts,
  gcpProjects,
  cloudflareAccounts,
  linodeAccounts,
  hetznerAccounts,
  onpremClusters,
  betterStackIntegrations,
  databaseConnections,
  uptimeKumaInstances,
  tailscaleClients,
  zeaburProviders,
  onOpenConnectorInfo,
}: {
  teamId: string
  awsAccounts: AwsAccount[]
  gcpProjects: GcpProject[]
  cloudflareAccounts: CloudflareAccount[]
  linodeAccounts: LinodeAccount[]
  hetznerAccounts: HetznerAccount[]
  onpremClusters: OnpremCluster[]
  betterStackIntegrations: BetterStackIntegration[]
  databaseConnections: DatabaseConnection[]
  uptimeKumaInstances: UptimeKumaInstance[]
  tailscaleClients: TailscaleOAuthClient[]
  zeaburProviders: ZeaburProvider[]
  onOpenConnectorInfo: OpenConnectorInfo
}): IntegrationPlatformRow[] {
  const awsAccountRows = Array.from(
    awsAccounts.reduce((map, role) => {
      const existing = map.get(role.accountId)

      if (existing) {
        existing.roles.push(role)
      } else {
        map.set(role.accountId, { accountId: role.accountId, alias: role.alias, roles: [role] })
      }

      return map
    }, new Map<string, { accountId: string; alias?: string; roles: AwsAccount[] }>()),
  ).map(([, account]) => account)
  const gcpProjectRows = Array.from(
    gcpProjects.reduce((map, serviceAccount) => {
      const existing = map.get(serviceAccount.projectId)

      if (existing) {
        existing.serviceAccounts.push(serviceAccount)
      } else {
        map.set(serviceAccount.projectId, {
          projectId: serviceAccount.projectId,
          alias: serviceAccount.alias,
          serviceAccounts: [serviceAccount],
        })
      }

      return map
    }, new Map<string, { projectId: string; alias?: string; serviceAccounts: GcpProject[] }>()),
  ).map(([, project]) => project)

  return [
    ...awsAccountRows.map((account) =>
      connectorRow(
        onOpenConnectorInfo,
        'aws',
        account.accountId,
        account.alias ?? account.accountId,
        {
          principal:
            account.roles.length === 1
              ? awsRoleName(account.roles[0].roleArn)
              : t('{n} roles', { n: account.roles.length }),
          status: t('AWS account'),
          onDelete: async () => {
            for (const role of account.roles) {
              await api.atlasUnbindAwsAccount(teamId, account.accountId, role.roleId)
            }
          },
        },
      ),
    ),
    ...gcpProjectRows.map((project) =>
      connectorRow(
        onOpenConnectorInfo,
        'gcp',
        project.projectId,
        project.alias ?? project.projectId,
        {
          principal:
            project.serviceAccounts.length === 1
              ? project.serviceAccounts[0].serviceAccountEmail
              : t('{n} service accounts', { n: project.serviceAccounts.length }),
          status: t('GCP project'),
          onDelete: async () => {
            for (const serviceAccount of project.serviceAccounts) {
              await api.atlasUnbindGcpProject(
                teamId,
                project.projectId,
                serviceAccount.serviceAccountId,
              )
            }
          },
        },
      ),
    ),
    ...cloudflareAccounts.map((account) =>
      connectorRow(
        onOpenConnectorInfo,
        'cloudflare',
        account.accountId,
        account.accountName ?? account.accountId,
        {
          principal: account.accountId,
          status: t('Cloudflare account'),
          onDelete: () => api.atlasUnbindCloudflareAccount(teamId, account.accountId),
        },
      ),
    ),
    ...linodeAccounts.map((account) =>
      connectorRow(onOpenConnectorInfo, 'linode', account.id, account.label, {
        principal: t('Personal access token'),
        status: t('Linode account'),
        onDelete: () => api.atlasUnbindLinodeAccount(teamId, account.id),
      }),
    ),
    ...hetznerAccounts.map((account) =>
      connectorRow(onOpenConnectorInfo, 'hetzner', account.id, account.label, {
        principal: t('API token'),
        status: t('Hetzner account'),
        onDelete: () => api.atlasUnbindHetznerAccount(teamId, account.id),
      }),
    ),
    ...onpremClusters.map((cluster) =>
      connectorRow(onOpenConnectorInfo, 'onprem-k8s', cluster.id, cluster.label, {
        principal: cluster.contextName,
        status: cluster.hasCredential ? 'Kubernetes' : t('Access credential required'),
        attention: cluster.hasCredential ? undefined : t('Access credential required'),
        onDelete: () => api.atlasDeleteOnpremCluster(teamId, cluster.id),
      }),
    ),
    ...betterStackIntegrations.map((integration) =>
      connectorRow(onOpenConnectorInfo, 'betterstack', integration.id, integration.label, {
        principal: [
          integration.hasUptimeApiToken ? 'Uptime' : null,
          integration.hasTelemetryApiToken ? 'Telemetry' : null,
        ]
          .filter(Boolean)
          .join(' + '),
        status: t('Better Stack integration'),
        onDelete: () => api.atlasUnbindBetterStackIntegration(teamId, integration.id),
      }),
    ),
    ...databaseConnections
      .filter((connection) => isDatabaseEngineReleased(connection.engine))
      .map((connection) => ({
        ...connectorRow(onOpenConnectorInfo, 'mongodb', connection.id, connection.name, {
          principal: connection.endpoint,
          status: t('{engine} connection', { engine: databaseEngineLabel(connection.engine) }),
          onDelete: () => api.atlasDeleteDatabaseConnection(teamId, connection.id),
        }),
        key: `database:${connection.id}`,
      })),
    ...uptimeKumaInstances.map((instance) =>
      connectorRow(onOpenConnectorInfo, 'uptime-kuma', instance.id, instance.label, {
        principal:
          instance.authType === 'token'
            ? t('Auth token')
            : instance.username || t('Username/password'),
        status: instance.baseUrl.replace(/^https?:\/\//, ''),
        onDelete: () => api.atlasUnbindUptimeKumaInstance(teamId, instance.id),
      }),
    ),
    ...tailscaleClients.map((client) =>
      connectorRow(onOpenConnectorInfo, 'tailscale', client.id, client.label, {
        principal: client.clientId,
        status: t('Tailscale OAuth client'),
        onDelete: () => api.atlasUnbindTailscaleClient(teamId, client.id),
      }),
    ),
    ...zeaburProviders.map((provider) =>
      connectorRow(onOpenConnectorInfo, 'zeabur', provider.zeaburId, provider.name, {
        principal: provider.zeaburId,
        status: provider.kind === 'team' ? t('Zeabur team') : t('Zeabur user'),
        onDelete: () => api.atlasUnbindZeaburProvider(teamId, provider.zeaburId),
      }),
    ),
  ]
}
