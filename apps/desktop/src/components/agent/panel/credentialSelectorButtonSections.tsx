import { CredentialSectionGroup } from './CredentialSectionGroup'
import { TEAM_SCOPED_PROVIDERS } from '../../../types'

import { OwnCredentialRow } from './OwnCredentialRow'
import { PersonalIdentityItem } from './PersonalIdentityItem'

import type { AccessKey } from './credentialAccess'
import type { CredentialSection, CredentialSelectorControl } from './credentialSections'
import type { useCredentialSections } from './credentialSelectorButtonHooks'
import type { PersonalCredential, PersonalCredentialProvider } from '../../../types'

export function CredentialSelectorSectionList({
  sections,
  value,
  unseen,
  personal,
  ownCredentials,
  onChange,
}: {
  sections: ReturnType<typeof useCredentialSections>
  value: CredentialSelectorControl['value']
  unseen: CredentialSelectorControl['unseen']
  /** The member's Personal Credentials; null hides the identity rows. */
  personal: PersonalCredential[] | null
  /** The member's own Personal Credentials, offered whether or not the team has a binding. */
  ownCredentials: {
    provider: PersonalCredentialProvider
    login: string
    status?: 'connected' | 'reconnect_required'
  }[]
  onChange: CredentialSelectorControl['onChange']
}) {
  const ownRow = (provider: PersonalCredentialProvider) => (
    <OwnCredentialRow
      key={provider}
      provider={provider}
      value={value}
      personal={personal}
      ownCredentials={ownCredentials}
      onChange={onChange}
    />
  )
  const identityRow = (provider: 'github' | 'linear', providerSections: CredentialSection[]) => {
    if (!personal) return null

    if (providerSections.length === 0) return ownRow(provider)

    return (
      <>
        {ownRow(provider)}
        <PersonalIdentityItem
          provider={provider}
          personal={personal}
          value={value}
          onChange={onChange}
        />
      </>
    )
  }

  const group = (sectionKey: keyof typeof sections, idsKey: AccessKey) => (
    <CredentialSectionGroup
      sections={sections[sectionKey]}
      selectedIds={value[idsKey]}
      newIds={unseen?.[idsKey]}
      onChangeIds={(ids) => onChange({ ...value, [idsKey]: ids })}
    />
  )

  return (
    <>
      {group('awsSections', 'awsRoleIds')}
      {group('gcpSections', 'gcpServiceAccountIds')}
      {group('linodeSections', 'linodeAccountIds')}
      {group('hetznerSections', 'hetznerAccountIds')}
      {group('tencentSections', 'tencentAccountIds')}
      {group('aliyunSections', 'aliyunAccountIds')}
      {group('volcengineSections', 'volcengineAccountIds')}
      {group('huaweiSections', 'huaweiAccountIds')}
      {group('azureSections', 'azureAccountIds')}
      {group('onpremSections', 'onpremClusterIds')}
      {group('vantaSections', 'vantaIntegrationIds')}
      {group('secureframeSections', 'secureframeIntegrationIds')}
      {group('resendSections', 'resendIntegrationIds')}
      {group('trelloSections', 'trelloIntegrationIds')}
      {group('betterStackSections', 'betterStackIntegrationIds')}
      {group('uptimeKumaSections', 'uptimeKumaInstanceIds')}
      {group('linearSections', 'linearWorkspaceIds')}
      {identityRow('linear', sections.linearSections)}
      {group('jiraSections', 'jiraSiteIds')}
      {group('asanaSections', 'asanaAccountIds')}
      {group('sentrySections', 'sentryAccountIds')}
      <CredentialSectionGroup
        sections={sections.posthogSections}
        selectedIds={value.posthogIntegrationIds}
        onChangeIds={(ids) => onChange({ ...value, posthogIntegrationIds: ids })}
      />
      <CredentialSectionGroup
        sections={sections.plaudSections}
        selectedIds={value.plaudAccountIds}
        onChangeIds={(ids) => onChange({ ...value, plaudAccountIds: ids })}
      />
      {group('tailscaleSections', 'tailscaleClientIds')}
      {group('zeaburSections', 'zeaburIds')}
      {group('githubSections', 'githubInstallationIds')}
      {identityRow('github', sections.githubSections)}
      {group('gitlabSections', 'gitlabBindingIds')}
      {group('grafanaSections', 'grafanaInstanceIds')}
      {group('sonarqubeSections', 'sonarqubeIntegrationIds')}
      {group('notionSections', 'notionIntegrationIds')}
      {group('figmaSections', 'figmaIntegrationIds')}
      {group('supabaseSections', 'supabaseIntegrationIds')}
      {group('vercelSections', 'vercelIntegrationIds')}
      {group('canvaSections', 'canvaIntegrationIds')}
      {group('upstashSections', 'upstashAccountIds')}
      {group('cloudflareSections', 'cloudflareAccountIds')}
      {group('instaboxSections', 'instaboxAccountIds')}
      {group('mcpServerSections', 'mcpServerIds')}
      {TEAM_SCOPED_PROVIDERS.map(ownRow)}
    </>
  )
}
