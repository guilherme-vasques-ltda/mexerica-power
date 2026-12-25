import { t } from '../../../i18n/index.ts'

import type { AgentCredentialOptions, AgentCredentialSelection } from '../../../api'

export type CredentialSelectorControl = {
  options: AgentCredentialOptions
  value: AgentCredentialSelection
  saving: boolean
  /** Options bound to the team since this conversation's selection was last saved. */
  unseen?: AgentCredentialSelection
  /** Called when the menu opens, to refresh available credential options. */
  onOpen: () => void
  onChange: (value: AgentCredentialSelection) => void
}

export type CredentialSection = {
  id: string
  provider:
    | 'aws'
    | 'gcp'
    | 'linode'
    | 'hetzner'
    | 'tencent'
    | 'aliyun'
    | 'volcengine'
    | 'huawei'
    | 'azure'
    | 'onprem-k8s'
    | 'betterstack'
    | 'uptime-kuma'
    | 'linear'
    | 'jira'
    | 'asana'
    | 'trello'
    | 'sentry'
    | 'posthog'
    | 'plaud'
    | 'instabox'
    | 'tailscale'
    | 'zeabur'
    | 'vanta'
    | 'secureframe'
    | 'resend'
    | 'github'
    | 'gitlab'
    | 'grafana'
    | 'sonarqube'
    | 'notion'
    | 'figma'
    | 'supabase'
    | 'vercel'
    | 'canva'
    | 'upstash'
    | 'cloudflare'
    | 'device'
    | 'mcp'
  title: string
  subtitle?: string
  items: { id: string; label: string; sublabel: string }[]
}

export function awsRoleName(roleArn: string): string {
  return roleArn.split('/').pop() || roleArn
}

export function serviceAccountName(serviceAccountEmail: string): string {
  return serviceAccountEmail.split('@')[0] || serviceAccountEmail
}

// No rows, no section.
export function credentialSection<Row>(
  provider: CredentialSection['provider'],
  title: string,
  rows: readonly Row[],
  toItem: (row: Row) => CredentialSection['items'][number],
): CredentialSection[] {
  return rows.length === 0 ? [] : [{ id: provider, provider, title, items: rows.map(toItem) }]
}

export function buildAwsCredentialSections(
  roles: AgentCredentialOptions['awsRoles'],
): CredentialSection[] {
  return credentialSection('aws', 'AWS', roles, (role) => ({
    id: role.roleId,
    label: `${role.accountAlias || role.accountId} · ${awsRoleName(role.roleArn)}`,
    sublabel: role.roleArn,
  }))
}

export function buildGcpCredentialSections(
  serviceAccounts: AgentCredentialOptions['gcpServiceAccounts'],
): CredentialSection[] {
  return credentialSection('gcp', 'Google Cloud / Firebase', serviceAccounts, (account) => ({
    id: account.serviceAccountId,
    label: `${account.projectId} · ${serviceAccountName(account.serviceAccountEmail)}`,
    sublabel: account.serviceAccountEmail,
  }))
}

export function buildOnpremCredentialSections(
  clusters: AgentCredentialOptions['onpremClusters'],
): CredentialSection[] {
  return credentialSection('onprem-k8s', 'Kubernetes', clusters, (cluster) => ({
    id: cluster.clusterId,
    label: cluster.label,
    sublabel: cluster.contextName,
  }))
}

export function buildZeaburCredentialSections(
  providers: AgentCredentialOptions['zeaburProviders'],
): CredentialSection[] {
  return credentialSection('zeabur', 'Zeabur', providers, (provider) => ({
    id: provider.zeaburId,
    label: provider.name,
    sublabel: `${provider.kind} · ${provider.zeaburId}`,
  }))
}

export function buildLinodeCredentialSections(
  accounts: AgentCredentialOptions['linodeAccounts'],
): CredentialSection[] {
  return credentialSection('linode', 'Linode', accounts, (account) => ({
    id: account.accountId,
    label: account.label,
    sublabel: account.accountId,
  }))
}

export function buildHetznerCredentialSections(
  accounts: AgentCredentialOptions['hetznerAccounts'],
): CredentialSection[] {
  return credentialSection('hetzner', 'Hetzner', accounts, (account) => ({
    id: account.accountId,
    label: account.label,
    sublabel: account.accountId,
  }))
}

export function buildTencentCredentialSections(
  accounts: AgentCredentialOptions['tencentAccounts'],
): CredentialSection[] {
  return credentialSection('tencent', 'Tencent Cloud', accounts, (account) => ({
    id: account.accountId,
    label: account.label,
    sublabel: account.roleArn,
  }))
}

export function buildAliyunCredentialSections(
  accounts: AgentCredentialOptions['aliyunAccounts'],
): CredentialSection[] {
  return credentialSection('aliyun', 'Alibaba Cloud', accounts, (account) => ({
    id: account.accountId,
    label: account.label,
    sublabel: account.roleArn,
  }))
}

export function buildHuaweiCredentialSections(
  accounts: AgentCredentialOptions['huaweiAccounts'],
): CredentialSection[] {
  return credentialSection('huawei', 'Huawei Cloud', accounts, (account) => ({
    id: account.accountId,
    label: account.label,
    sublabel: account.domainId,
  }))
}

export function buildVolcengineCredentialSections(
  accounts: AgentCredentialOptions['volcengineAccounts'],
): CredentialSection[] {
  return credentialSection('volcengine', 'Volcengine', accounts, (account) => ({
    id: account.accountId,
    label: account.label,
    sublabel: account.roleTrn,
  }))
}

// Show usable devices, plus a selected one that is away so it can still be unticked.
export function shownDevices(devices: AgentCredentialOptions['devices'], selectedIds: string[]) {
  return devices.filter(
    (device) => device.available !== false || selectedIds.includes(device.deviceId),
  )
}

export function usableDeviceIds(devices: AgentCredentialOptions['devices'] | undefined) {
  return (devices ?? []).filter((device) => device.available !== false).map((d) => d.deviceId)
}

// Select-all adds the usable devices; a selected unavailable one stays selected.
export function selectAllDevices(
  selectedIds: string[],
  devices: AgentCredentialOptions['devices'],
): string[] {
  return [...new Set([...selectedIds, ...usableDeviceIds(devices)])]
}

export function buildDeviceCredentialSections(
  allDevices: AgentCredentialOptions['devices'],
  selectedIds: string[],
): CredentialSection[] {
  const devices = shownDevices(allDevices, selectedIds)

  if (devices.length === 0) return []

  return [
    {
      id: 'device',
      provider: 'device' as const,
      title: t('Computers'),
      items: devices.map((device) => ({
        id: device.deviceId,
        label: device.label,
        sublabel:
          device.available === false ? `${device.platform} · ${t('Unavailable')}` : device.platform,
      })),
    },
  ]
}
