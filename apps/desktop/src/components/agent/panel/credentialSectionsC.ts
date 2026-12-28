import { t } from '../../../i18n/index.ts'

import { credentialSection } from './credentialSections.ts'

import type { CredentialSection } from './credentialSections'
import type { AgentCredentialOptions } from '../../../api'

export function buildGithubCredentialSections(
  installations: AgentCredentialOptions['githubInstallations'],
): CredentialSection[] {
  return credentialSection('github', 'GitHub', installations, (installation) => ({
    id: installation.installationId,
    label: installation.accountLogin,
    sublabel: installation.accountType === 'Organization' ? t('Organization') : t('User'),
  }))
}

export function buildGitlabCredentialSections(
  bindings: AgentCredentialOptions['gitlabBindings'],
): CredentialSection[] {
  return credentialSection('gitlab', 'GitLab', bindings, (binding) => ({
    id: binding.bindingId,
    label: binding.username,
    sublabel: binding.hostUrl.replace(/^https?:\/\//, ''),
  }))
}

export function buildGrafanaCredentialSections(
  instances: AgentCredentialOptions['grafanaInstances'],
): CredentialSection[] {
  return credentialSection('grafana', 'Grafana', instances, (instance) => ({
    id: instance.instanceId,
    label: instance.name,
    sublabel: instance.grafanaUrl.replace(/^https?:\/\//, ''),
  }))
}

export function buildSonarqubeCredentialSections(
  integrations: AgentCredentialOptions['sonarqubeIntegrations'],
): CredentialSection[] {
  return credentialSection('sonarqube', 'SonarQube', integrations, (integration) => ({
    id: integration.integrationId,
    label: integration.label,
    sublabel: integration.baseUrl.replace(/^https?:\/\//, ''),
  }))
}

export function buildNotionCredentialSections(
  integrations: AgentCredentialOptions['notionIntegrations'],
): CredentialSection[] {
  return credentialSection('notion', 'Notion', integrations, (integration) => ({
    id: integration.integrationId,
    label: integration.label,
    sublabel: integration.workspaceName ?? '',
  }))
}

export function buildFigmaCredentialSections(
  integrations: AgentCredentialOptions['figmaIntegrations'],
): CredentialSection[] {
  return credentialSection('figma', 'Figma', integrations, (integration) => ({
    id: integration.integrationId,
    label: integration.label,
    sublabel: integration.handle,
  }))
}

export function buildSupabaseCredentialSections(
  integrations: AgentCredentialOptions['supabaseIntegrations'],
): CredentialSection[] {
  return credentialSection('supabase', 'Supabase', integrations, (integration) => ({
    id: integration.integrationId,
    label: integration.label,
    sublabel: integration.handle,
  }))
}

export function buildVercelCredentialSections(
  integrations: AgentCredentialOptions['vercelIntegrations'],
): CredentialSection[] {
  return credentialSection('vercel', 'Vercel', integrations, (integration) => ({
    id: integration.integrationId,
    label: integration.label,
    sublabel: integration.handle,
  }))
}

export function buildCanvaCredentialSections(
  integrations: AgentCredentialOptions['canvaIntegrations'],
): CredentialSection[] {
  return credentialSection('canva', 'Canva', integrations, (integration) => ({
    id: integration.integrationId,
    label: integration.label,
    sublabel: integration.handle,
  }))
}

export function buildUpstashCredentialSections(
  accounts: AgentCredentialOptions['upstashAccounts'],
): CredentialSection[] {
  return credentialSection('upstash', 'Upstash', accounts, (account) => ({
    id: account.accountId,
    label: account.label,
    sublabel: account.email ?? '',
  }))
}

export function buildCloudflareCredentialSections(
  accounts: AgentCredentialOptions['cloudflareAccounts'],
): CredentialSection[] {
  return credentialSection('cloudflare', 'Cloudflare', accounts, (account) => ({
    id: account.accountId,
    label: account.accountName ?? account.accountId,
    sublabel: account.accountId,
  }))
}

export function buildInstaboxCredentialSections(
  accounts: AgentCredentialOptions['instaboxAccounts'],
): CredentialSection[] {
  return credentialSection('instabox', 'instabox', accounts, (account) => ({
    id: account.accountId,
    label: account.label,
    sublabel: account.accountId,
  }))
}

export function buildMcpServerCredentialSections(
  servers: AgentCredentialOptions['mcpServers'],
): CredentialSection[] {
  if (!servers || servers.length === 0) return []

  return [
    {
      id: 'mcp',
      provider: 'mcp' as const,
      title: t('MCP servers'),
      items: servers.map((server) => ({
        id: server.id,
        label: server.name,
        sublabel: server.url ?? '',
      })),
    },
  ]
}
