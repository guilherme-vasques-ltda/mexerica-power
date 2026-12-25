import { teamByosBindings } from '@/models'

import type { BindingCollection } from '@/lib/byos/access-routes'
import type {
  CloudflareAccountBinding,
  GithubInstallationBinding,
  TeamByosBindings,
} from '@/models'
import type { ObjectId } from 'mongodb'

type BindingOf<K extends BindingCollection> = NonNullable<TeamByosBindings[K]>[number]

const bindingFinder =
  <K extends BindingCollection>(collection: K) =>
  async (teamId: ObjectId, bindingId: ObjectId): Promise<BindingOf<K> | null> => {
    const doc = await teamByosBindings().findOne(
      { _id: teamId },
      { projection: { [collection]: 1 } },
    )
    const bindings: BindingOf<K>[] = doc?.[collection] ?? []

    return bindings.find((b) => b.id.equals(bindingId)) ?? null
  }

export const findGrafanaInstance = bindingFinder('grafanaInstances')
export const findLinodeAccount = bindingFinder('linodeAccounts')
export const findHetznerAccount = bindingFinder('hetznerAccounts')
export const findBetterStackIntegration = bindingFinder('betterStackIntegrations')
export const findUptimeKumaInstance = bindingFinder('uptimeKumaInstances')
export const findTailscaleClient = bindingFinder('tailscaleClients')
export const findGitlabBinding = bindingFinder('gitlabAccounts')
export const findLinearWorkspace = bindingFinder('linearWorkspaces')
export const findVantaIntegration = bindingFinder('vantaIntegrations')
export const findSecureframeIntegration = bindingFinder('secureframeIntegrations')
export const findSonarqubeIntegration = bindingFinder('sonarqubeIntegrations')
export const findNotionIntegration = bindingFinder('notionIntegrations')
export const findUpstashAccount = bindingFinder('upstashAccounts')
export const findResendIntegration = bindingFinder('resendIntegrations')
export const findJiraSite = bindingFinder('jiraSites')
export const findAsanaAccount = bindingFinder('asanaAccounts')
export const findSentryAccount = bindingFinder('sentryAccounts')
export const findPosthogIntegration = bindingFinder('posthogIntegrations')
export const findTrelloIntegration = bindingFinder('trelloIntegrations')

export async function findGithubInstallation(
  teamId: ObjectId,
  installationId: number,
): Promise<GithubInstallationBinding | null> {
  const doc = await teamByosBindings().findOne(
    { _id: teamId },
    { projection: { githubInstallations: 1 } },
  )

  return (doc?.githubInstallations ?? []).find((b) => b.installationId === installationId) ?? null
}

export async function findCloudflareAccount(
  teamId: ObjectId,
  accountId: string,
): Promise<CloudflareAccountBinding | null> {
  const doc = await teamByosBindings().findOne(
    { _id: teamId },
    { projection: { cloudflareAccounts: 1 } },
  )

  return (doc?.cloudflareAccounts ?? []).find((b) => b.accountId === accountId) ?? null
}

export async function removeGithubInstallationFromAllTeams(
  installationId: number,
): Promise<number> {
  const result = await teamByosBindings().updateMany(
    { 'githubInstallations.installationId': installationId },
    {
      $pull: { githubInstallations: { installationId } },
      $set: { updatedAt: new Date() },
    },
  )

  return result.modifiedCount
}
