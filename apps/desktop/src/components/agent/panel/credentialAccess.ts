import { pruneSelectionToAvailable } from '../../../lib/credentialSelection.ts'

import { EMPTY_CREDENTIAL_ACCESS, EMPTY_CREDENTIAL_OPTIONS } from './constants.ts'
import { usableDeviceIds } from './credentialSections.ts'
import { keepTeamIdentity, teamIdentityOf } from './personalIdentity.ts'

import type { IdentityKey } from './personalIdentity.ts'

import type { AgentCredentialOptions, AgentCredentialSelection } from '../../../api'

export type AccessKey = Exclude<keyof AgentCredentialSelection, IdentityKey>

const ACCESS_KEYS = Object.keys(EMPTY_CREDENTIAL_ACCESS) as AccessKey[]
const OPTION_KEYS = Object.keys(EMPTY_CREDENTIAL_OPTIONS) as (keyof AgentCredentialOptions)[]

export function normalizeCredentialAccess(
  value: Partial<AgentCredentialSelection> | null | undefined,
): AgentCredentialSelection {
  return {
    ...(Object.fromEntries(ACCESS_KEYS.map((key) => [key, value?.[key] ?? []])) as Record<
      AccessKey,
      string[]
    >),
    ...teamIdentityOf(value),
  }
}

export function normalizeCredentialOptions(
  value: Partial<AgentCredentialOptions> | null | undefined,
): AgentCredentialOptions {
  return Object.fromEntries(
    OPTION_KEYS.map((key) => [key, value?.[key] ?? []]),
  ) as AgentCredentialOptions
}

export function sortedIds(ids: readonly string[]): string[] {
  return [...ids].sort((a, b) => a.localeCompare(b))
}

export function credentialSelectionSignature(value: AgentCredentialSelection): string {
  return JSON.stringify({
    ...Object.fromEntries(ACCESS_KEYS.map((key) => [key, sortedIds(value[key])])),
    teamIdentity: sortedIds(value.teamIdentity ?? []),
    personalCredentialIds: sortedIds(value.personalCredentialIds ?? []),
    allCredentials: Boolean(value.allCredentials),
    allDevices: Boolean(value.allDevices),
  })
}

export function allCredentialAccess(options: AgentCredentialOptions): AgentCredentialSelection {
  return {
    awsRoleIds: (options.awsRoles ?? []).map((role) => role.roleId),
    gcpServiceAccountIds: (options.gcpServiceAccounts ?? []).map(
      (account) => account.serviceAccountId,
    ),
    linodeAccountIds: (options.linodeAccounts ?? []).map((account) => account.accountId),
    hetznerAccountIds: (options.hetznerAccounts ?? []).map((account) => account.accountId),
    tencentAccountIds: (options.tencentAccounts ?? []).map((account) => account.accountId),
    aliyunAccountIds: (options.aliyunAccounts ?? []).map((account) => account.accountId),
    volcengineAccountIds: (options.volcengineAccounts ?? []).map((account) => account.accountId),
    huaweiAccountIds: (options.huaweiAccounts ?? []).map((account) => account.accountId),
    azureAccountIds: (options.azureAccounts ?? []).map((account) => account.accountId),
    onpremClusterIds: (options.onpremClusters ?? []).map((cluster) => cluster.clusterId),
    betterStackIntegrationIds: (options.betterStackIntegrations ?? []).map(
      (integration) => integration.integrationId,
    ),
    uptimeKumaInstanceIds: (options.uptimeKumaInstances ?? []).map(
      (instance) => instance.instanceId,
    ),
    linearWorkspaceIds: (options.linearWorkspaces ?? []).map((workspace) => workspace.workspaceId),
    jiraSiteIds: (options.jiraSites ?? []).map((site) => site.siteId),
    asanaAccountIds: (options.asanaAccounts ?? []).map((account) => account.accountId),
    sentryAccountIds: (options.sentryAccounts ?? []).map((account) => account.accountId),
    posthogIntegrationIds: (options.posthogIntegrations ?? []).map(
      (integration) => integration.integrationId,
    ),
    plaudAccountIds: (options.plaudAccounts ?? []).map((account) => account.bindingId),
    tailscaleClientIds: (options.tailscaleClients ?? []).map((client) => client.clientId),
    zeaburIds: (options.zeaburProviders ?? []).map((provider) => provider.zeaburId),
    vantaIntegrationIds: (options.vantaIntegrations ?? []).map(
      (integration) => integration.integrationId,
    ),
    secureframeIntegrationIds: (options.secureframeIntegrations ?? []).map(
      (integration) => integration.integrationId,
    ),
    resendIntegrationIds: (options.resendIntegrations ?? []).map(
      (integration) => integration.integrationId,
    ),
    trelloIntegrationIds: (options.trelloIntegrations ?? []).map(
      (integration) => integration.integrationId,
    ),
    githubInstallationIds: (options.githubInstallations ?? []).map(
      (installation) => installation.installationId,
    ),
    gitlabBindingIds: (options.gitlabBindings ?? []).map((binding) => binding.bindingId),
    grafanaInstanceIds: (options.grafanaInstances ?? []).map((instance) => instance.instanceId),
    sonarqubeIntegrationIds: (options.sonarqubeIntegrations ?? []).map(
      (integration) => integration.integrationId,
    ),
    notionIntegrationIds: (options.notionIntegrations ?? []).map((item) => item.integrationId),
    figmaIntegrationIds: (options.figmaIntegrations ?? []).map((item) => item.integrationId),
    supabaseIntegrationIds: (options.supabaseIntegrations ?? []).map((item) => item.integrationId),
    vercelIntegrationIds: (options.vercelIntegrations ?? []).map((item) => item.integrationId),
    canvaIntegrationIds: (options.canvaIntegrations ?? []).map((item) => item.integrationId),
    upstashAccountIds: (options.upstashAccounts ?? []).map((account) => account.accountId),
    cloudflareAccountIds: (options.cloudflareAccounts ?? []).map((account) => account.accountId),
    instaboxAccountIds: (options.instaboxAccounts ?? []).map((account) => account.accountId),
    deviceIds: (options.devices ?? []).map((device) => device.deviceId),
    // Custom remote MCP servers are opt-in and carry team secrets: never included in select-all.
    mcpServerIds: [],
    personalCredentialIds: (options.personalCredentials ?? []).map((own) => own.provider),
  }
}

/** Every credential id currently offered by `options`, including opt-in custom MCP servers. */
export function availableCredentialAccess(
  options: AgentCredentialOptions,
): AgentCredentialSelection {
  return {
    ...allCredentialAccess(options),
    mcpServerIds: (options.mcpServers ?? []).map((server) => server.id),
  }
}

// What a conversation starts with when the user hasn't chosen: All, so ones
// added later are included too. The ids are what All covers now. Custom remote
// MCP servers stay opt-in (mcpServerIds: [] in allCredentialAccess).
export function defaultCredentialAccess(options: AgentCredentialOptions): AgentCredentialSelection {
  return {
    ...allCredentialAccess(options),
    deviceIds: usableDeviceIds(options.devices),
    allCredentials: true,
    allDevices: true,
  }
}

// Drop selected ids no longer in the options (e.g. a connector deleted since
// this conversation last ran). `availableCredentialAccess`, not `allCredentialAccess`,
// is the source of valid ids, so an explicitly-enabled custom MCP server survives
// a refresh. teamIdentity and All are not ids and are kept as is.
export function pruneCredentialAccessToOptions(
  access: AgentCredentialSelection,
  options: AgentCredentialOptions,
): AgentCredentialSelection {
  const pruned = pruneSelectionToAvailable<AccessKey>(access, availableCredentialAccess(options))

  return keepTeamIdentity(pruned, access)
}

// Options start out as a sentinel and are filled by an async fetch; pruning
// against the sentinel would blank a perfectly good stored selection, so the
// caller must know the difference between "nothing available" and "not loaded".
export function credentialOptionsLoaded(options: AgentCredentialOptions): boolean {
  return options !== EMPTY_CREDENTIAL_OPTIONS
}

export function reconcileStoredCredentialAccess(
  stored: Partial<AgentCredentialSelection> | null | undefined,
  options: AgentCredentialOptions,
): AgentCredentialSelection {
  if (!credentialOptionsLoaded(options)) {
    return normalizeCredentialAccess(stored ?? EMPTY_CREDENTIAL_ACCESS)
  }
  // No stored selection means the default (All), not "nothing".
  const normalized = normalizeCredentialAccess(stored ?? defaultCredentialAccess(options))

  return pruneCredentialAccessToOptions(normalized, options)
}

export function emptyCredentialAccess(): AgentCredentialSelection {
  return normalizeCredentialAccess(null)
}

export function credentialOptionsCount(options: AgentCredentialOptions): number {
  return Object.values(options).reduce(
    (sum: number, items: unknown) => sum + (Array.isArray(items) ? items.length : 0),
    0,
  )
}
