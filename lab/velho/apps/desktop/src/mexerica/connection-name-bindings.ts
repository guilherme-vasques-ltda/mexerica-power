import { api } from '../api'

import { groupBindings } from './connection-names'

/**
 * The connector page lists some providers by an id that is not the binding's: AWS by account,
 * Google Cloud by project, Cloudflare and Azure by account, Zeabur by Zeabur id, GitHub by
 * installation, and Slack, Lark and Discord by the provider itself. The names API keys every
 * row by binding id, so this maps each screen id to the bindings behind it. Undefined means
 * the screen id already is the binding id.
 */
export type ScreenBindings = Map<string, string[]> | 'all-rows' | undefined

export async function loadScreenBindings(
  teamId: string,
  provider: string,
): Promise<ScreenBindings> {
  switch (provider) {
    case 'aws':
      return groupBindings(
        (await api.atlasListAwsAccounts(teamId)).map((item) => ({
          screen: item.accountId,
          binding: item.roleId,
        })),
      )
    case 'gcp':
      return groupBindings(
        (await api.atlasListGcpProjects(teamId)).map((item) => ({
          screen: item.projectId,
          binding: item.serviceAccountId,
        })),
      )
    case 'cloudflare':
      return groupBindings(
        (await api.atlasListCloudflareAccounts(teamId)).map((item) => ({
          screen: item.accountId,
          binding: item.id,
        })),
      )
    case 'azure':
      return groupBindings(
        (await api.atlasListAzureAccounts(teamId)).map((item) => ({
          screen: item.subscriptionId,
          binding: item.id,
        })),
      )
    case 'zeabur':
      return groupBindings(
        (await api.atlasListZeaburProviders(teamId)).map((item) => ({
          screen: item.zeaburId,
          binding: item.providerId,
        })),
      )
    case 'github':
      return groupBindings(
        (await api.atlasListGithubInstallations(teamId)).map((item) => ({
          screen: String(item.installationId),
          binding: item.id,
        })),
      )
    case 'slack':
    case 'lark':
    case 'discord':
      return 'all-rows'
    default:
      return undefined
  }
}
