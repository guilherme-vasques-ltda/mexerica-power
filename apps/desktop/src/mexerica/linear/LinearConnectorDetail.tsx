import { ConnectorServiceDetail } from '../../views/cloud/ConnectorServiceDetail'

import { LinearScreen } from './LinearPage'

import type { AtlasTeam, PersonalCredentialProvider } from '../../types'
import type { AddIntegrationKey } from '../../views/addIntegrationCatalog'
import type { IntegrationPlatformRow } from '../../views/cloud/team-home-bind'

/** The personal-provider page Connectors opens; Linear takes over when the server knows it. */
export function LinearConnectorDetail({
  team,
  personalProvider,
  rows,
  sharing,
  onOpen,
  onAdd,
  onOpenSettingsSection,
  error,
  retry,
}: {
  team: AtlasTeam | undefined
  personalProvider: PersonalCredentialProvider
  rows: IntegrationPlatformRow[]
  sharing: Record<string, { owned: boolean; shared: boolean }> | undefined
  onOpen: (rows: IntegrationPlatformRow[]) => void
  onAdd: (key: AddIntegrationKey) => void
  onOpenSettingsSection: (section: string) => void
  error: boolean
  retry: () => unknown
}) {
  const legacy = (
    <ConnectorServiceDetail
      team={team}
      personalProvider={personalProvider}
      rows={rows}
      sharing={sharing}
      onOpen={onOpen}
      onAdd={onAdd}
      onOpenSettingsSection={onOpenSettingsSection}
      error={error}
      retry={retry}
    />
  )

  if (personalProvider !== 'linear' || !team) return legacy

  return <LinearScreen teamId={team.id} fallback={legacy} />
}
