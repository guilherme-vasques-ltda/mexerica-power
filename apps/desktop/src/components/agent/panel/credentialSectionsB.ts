import { t } from '../../../i18n/index.ts'

import { credentialSection } from './credentialSections.ts'

import type { CredentialSection } from './credentialSections'
import type { AgentCredentialOptions } from '../../../api'

export function buildAzureCredentialSections(
  accounts: AgentCredentialOptions['azureAccounts'],
): CredentialSection[] {
  return credentialSection('azure', 'Microsoft Azure', accounts, (account) => ({
    id: account.accountId,
    label: account.label,
    sublabel: account.subscriptionId,
  }))
}

export function buildVantaCredentialSections(
  integrations: AgentCredentialOptions['vantaIntegrations'],
): CredentialSection[] {
  return credentialSection('vanta', 'Vanta', integrations, (integration) => ({
    id: integration.integrationId,
    label: integration.label,
    sublabel: integration.authType === 'oauth' ? 'OAuth' : t('Client credentials'),
  }))
}

export function buildSecureframeCredentialSections(
  integrations: AgentCredentialOptions['secureframeIntegrations'],
): CredentialSection[] {
  return credentialSection('secureframe', 'Secureframe', integrations, (integration) => ({
    id: integration.integrationId,
    label: integration.label,
    sublabel: t('{region} region', { region: integration.region.toUpperCase() }),
  }))
}

export function buildResendCredentialSections(
  integrations: AgentCredentialOptions['resendIntegrations'],
): CredentialSection[] {
  return credentialSection('resend', 'Resend', integrations, (integration) => ({
    id: integration.integrationId,
    label: integration.label,
    sublabel: integration.permission === 'sending_access' ? t('Can send email') : t('Full access'),
  }))
}
export function buildTrelloCredentialSections(
  integrations: AgentCredentialOptions['trelloIntegrations'],
): CredentialSection[] {
  return credentialSection('trello', 'Trello', integrations, (i) => ({
    id: i.integrationId,
    label: i.label,
    sublabel: i.username,
  }))
}

export function buildBetterStackCredentialSections(
  integrations: AgentCredentialOptions['betterStackIntegrations'],
): CredentialSection[] {
  return credentialSection('betterstack', 'Better Stack', integrations, (integration) => ({
    id: integration.integrationId,
    label: integration.label,
    sublabel: [
      integration.hasUptimeApiToken ? 'Uptime' : null,
      integration.hasTelemetryApiToken ? 'Telemetry' : null,
    ]
      .filter(Boolean)
      .join(' + '),
  }))
}

export function buildUptimeKumaCredentialSections(
  instances: AgentCredentialOptions['uptimeKumaInstances'],
): CredentialSection[] {
  return credentialSection('uptime-kuma', 'Uptime Kuma', instances, (instance) => ({
    id: instance.instanceId,
    label: instance.label,
    sublabel: `${instance.authType === 'token' ? t('Auth token') : t('Username/password')} · ${instance.baseUrl.replace(/^https?:\/\//, '')}`,
  }))
}

export function buildLinearCredentialSections(
  workspaces: AgentCredentialOptions['linearWorkspaces'],
): CredentialSection[] {
  return credentialSection('linear', 'Linear', workspaces, (workspace) => ({
    id: workspace.workspaceId,
    label: workspace.label,
    sublabel: workspace.workspaceName,
  }))
}

export function buildJiraCredentialSections(
  sites: AgentCredentialOptions['jiraSites'],
): CredentialSection[] {
  return credentialSection('jira', 'Jira', sites, (site) => ({
    id: site.siteId,
    label: site.label,
    sublabel: site.siteUrl.replace(/^https?:\/\//, ''),
  }))
}

export function buildAsanaCredentialSections(
  accounts: AgentCredentialOptions['asanaAccounts'],
): CredentialSection[] {
  return credentialSection('asana', 'Asana', accounts, (account) => ({
    id: account.accountId,
    label: account.label,
    sublabel: account.accountEmail ?? '',
  }))
}

export function buildSentryCredentialSections(
  accounts: AgentCredentialOptions['sentryAccounts'],
): CredentialSection[] {
  return credentialSection('sentry', 'Sentry', accounts, (account) => ({
    id: account.accountId,
    label: account.label,
    sublabel: account.userEmail ?? '',
  }))
}

export function buildPlaudCredentialSections(
  accounts: AgentCredentialOptions['plaudAccounts'],
): CredentialSection[] {
  return credentialSection('plaud', 'Plaud', accounts, (account) => ({
    id: account.bindingId,
    label: account.label,
    sublabel: t('Recordings & transcripts'),
  }))
}

export function buildPosthogCredentialSections(
  integrations: AgentCredentialOptions['posthogIntegrations'],
): CredentialSection[] {
  return credentialSection('posthog', 'PostHog', integrations, (integration) => ({
    id: integration.integrationId,
    label: integration.label,
    sublabel:
      integration.projects.map((project) => project.name).join(', ') || integration.apiBaseUrl,
  }))
}

export function buildTailscaleCredentialSections(
  clients: AgentCredentialOptions['tailscaleClients'],
): CredentialSection[] {
  return credentialSection('tailscale', 'Tailscale', clients, (client) => ({
    id: client.clientId,
    label: client.label,
    sublabel: client.oauthClientId,
  }))
}
