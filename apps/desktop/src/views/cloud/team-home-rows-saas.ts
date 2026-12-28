import { api } from '../../api'
import { t } from '../../i18n/index.ts'

import { connectorRow } from './team-home-bind'
import { buildComposioRows } from './team-home-rows-composio'

import type {
  AliyunAccount,
  AzureAccount,
  HuaweiAccount,
  InstaboxAccount,
  FigmaIntegration,
  SupabaseIntegration,
  VercelIntegration,
  CanvaIntegration,
  NotionIntegration,
  ResendIntegration,
  TrelloIntegration,
  SecureframeIntegration,
  SonarqubeIntegration,
  TencentAccount,
  UpstashAccount,
  VantaIntegration,
  VolcengineAccount,
} from '../../types'
import type { IntegrationPlatformRow, OpenConnectorInfo } from './team-home-bind'

export function buildSaasConnectorRows({
  teamId,
  vantaIntegrations,
  secureframeIntegrations,
  sonarqubeIntegrations,
  notionIntegrations,
  figmaIntegrations,
  supabaseIntegrations,
  vercelIntegrations,
  canvaIntegrations,
  upstashAccounts,
  resendIntegrations,
  trelloIntegrations,
  instaboxAccounts,
  tencentAccounts,
  aliyunAccounts,
  volcengineAccounts,
  huaweiAccounts,
  azureAccounts,
  onOpenConnectorInfo,
}: {
  teamId: string
  vantaIntegrations: VantaIntegration[]
  secureframeIntegrations: SecureframeIntegration[]
  sonarqubeIntegrations: SonarqubeIntegration[]
  notionIntegrations: NotionIntegration[]
  figmaIntegrations: FigmaIntegration[]
  supabaseIntegrations: SupabaseIntegration[]
  vercelIntegrations: VercelIntegration[]
  canvaIntegrations: CanvaIntegration[]
  upstashAccounts: UpstashAccount[]
  resendIntegrations: ResendIntegration[]
  trelloIntegrations: TrelloIntegration[]
  instaboxAccounts: InstaboxAccount[]
  tencentAccounts: TencentAccount[]
  aliyunAccounts: AliyunAccount[]
  volcengineAccounts: VolcengineAccount[]
  huaweiAccounts: HuaweiAccount[]
  azureAccounts: AzureAccount[]
  onOpenConnectorInfo: OpenConnectorInfo
}): IntegrationPlatformRow[] {
  // Azure groups by subscription — the analog of an AWS account / GCP project.
  // One subscription can carry several app bindings (operational + a break-glass
  // permission-admin one), so collapse them into one row per subscription.
  const azureSubscriptionRows = Array.from(
    azureAccounts.reduce((map, app) => {
      const existing = map.get(app.subscriptionId)

      if (existing) {
        existing.apps.push(app)
      } else {
        map.set(app.subscriptionId, { subscriptionId: app.subscriptionId, apps: [app] })
      }

      return map
    }, new Map<string, { subscriptionId: string; apps: AzureAccount[] }>()),
  ).map(([, subscription]) => subscription)

  return [
    ...vantaIntegrations.map((integration) =>
      connectorRow(
        onOpenConnectorInfo,
        'vanta',
        integration.id,
        integration.orgDisplayName || integration.label,
        {
          principal: t('Client credentials'),
          status: t('Vanta integration'),
          onDelete: () => api.atlasUnbindVantaIntegration(teamId, integration.id),
        },
      ),
    ),
    ...secureframeIntegrations.map((integration) =>
      connectorRow(onOpenConnectorInfo, 'secureframe', integration.id, integration.label, {
        principal: t('API key · {region}', { region: integration.region.toUpperCase() }),
        status: t('Secureframe integration'),
        onDelete: () => api.atlasUnbindSecureframeIntegration(teamId, integration.id),
      }),
    ),
    ...sonarqubeIntegrations.map((integration) =>
      connectorRow(onOpenConnectorInfo, 'sonarqube', integration.id, integration.label, {
        principal: integration.baseUrl,
        status: integration.version ? `SonarQube ${integration.version}` : t('SonarQube instance'),
        onDelete: () => api.atlasUnbindSonarqubeIntegration(teamId, integration.id),
      }),
    ),
    ...notionIntegrations.map((integration) =>
      connectorRow(onOpenConnectorInfo, 'notion', integration.id, integration.label, {
        principal: integration.workspaceName || t('Notion workspace'),
        status: t('Notion integration'),
        onDelete: () => api.atlasUnbindNotionIntegration(teamId, integration.id),
      }),
    ),
    ...buildComposioRows({
      teamId,
      figmaIntegrations,
      supabaseIntegrations,
      vercelIntegrations,
      canvaIntegrations,
      onOpenConnectorInfo,
    }),
    ...upstashAccounts.map((account) =>
      connectorRow(onOpenConnectorInfo, 'upstash', account.id, account.label, {
        principal: account.email,
        status: t('Upstash account'),
        onDelete: () => api.atlasUnbindUpstashAccount(teamId, account.id),
      }),
    ),
    ...trelloIntegrations.map((integration) =>
      connectorRow(onOpenConnectorInfo, 'trello', integration.id, integration.label, {
        principal: integration.username,
        status: t('Connected'),
        onDelete: () => api.atlasUnbindTrelloIntegration(teamId, integration.id),
      }),
    ),
    ...resendIntegrations.map((integration) =>
      connectorRow(onOpenConnectorInfo, 'resend', integration.id, integration.label, {
        principal:
          integration.permission === 'sending_access' ? t('Sending access') : t('Full access'),
        status: t('Resend integration'),
        onDelete: () => api.atlasUnbindResendIntegration(teamId, integration.id),
      }),
    ),
    // Unbinding is refused by the backend while computers still live on the account.
    ...instaboxAccounts.map((account) =>
      connectorRow(onOpenConnectorInfo, 'instabox', account.id, account.label, {
        principal: t('API key'),
        status: t('instabox account'),
        attention: account.keyRejectedAt ? t('API key rejected') : undefined,
        onDelete: () => api.unbindInstaboxAccount(teamId, account.id),
      }),
    ),
    ...tencentAccounts.map((account) =>
      connectorRow(onOpenConnectorInfo, 'tencent', account.id, account.label, {
        principal: t('Role · {arn}', { arn: account.roleArn }),
        status:
          account.site === 'international'
            ? t('Tencent Cloud · International')
            : t('Tencent Cloud · China'),
        onDelete: () => api.atlasUnbindTencentAccount(teamId, account.id),
      }),
    ),
    ...aliyunAccounts.map((account) =>
      connectorRow(onOpenConnectorInfo, 'aliyun', account.id, account.label, {
        principal: t('Role · {arn}', { arn: account.roleArn }),
        status:
          account.site === 'international'
            ? t('Alibaba Cloud · International')
            : t('Aliyun · China'),
        onDelete: () => api.atlasUnbindAliyunAccount(teamId, account.id),
      }),
    ),
    ...volcengineAccounts.map((account) =>
      connectorRow(onOpenConnectorInfo, 'volcengine', account.id, account.label, {
        principal: t('Role · {arn}', { arn: account.roleTrn }),
        status: t('Volcengine account'),
        onDelete: () => api.atlasUnbindVolcengineAccount(teamId, account.id),
      }),
    ),
    ...huaweiAccounts.map((account) =>
      connectorRow(onOpenConnectorInfo, 'huawei', account.id, account.label, {
        principal: t('Identity provider · {id}', { id: account.idpId }),
        status: t('Huawei Cloud account'),
        onDelete: () => api.atlasUnbindHuaweiAccount(teamId, account.id),
      }),
    ),
    ...azureSubscriptionRows.map((subscription) =>
      connectorRow(
        onOpenConnectorInfo,
        'azure',
        subscription.subscriptionId,
        subscription.subscriptionId,
        {
          principal:
            subscription.apps.length === 1
              ? subscription.apps[0].label
              : t('{n} apps', { n: subscription.apps.length }),
          status: t('Azure subscription'),
          onDelete: async () => {
            for (const app of subscription.apps) {
              await api.atlasUnbindAzureAccount(teamId, app.id)
            }
          },
        },
      ),
    ),
  ]
}
