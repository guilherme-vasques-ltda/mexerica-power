import { useState } from 'react'

import { t } from '../i18n'
import { ConnectorInfoPage } from '../views/connector-info/ConnectorInfoPage'

import { useTeamConnectionNames } from './connection-name-surfaces'
import { namedLabel } from './connection-names'
import { ConnectionRenameDialog } from './ConnectionRename'

import type { ConnectionNameEntry } from './use-connection-names'
import type { ComponentProps } from 'react'

/**
 * The connector page with each connection's name and number, and Rename where the server allows
 * it. Without the names API the page is exactly the one it wraps.
 */
export function NamedConnectorInfoPage({
  teamId,
  connections,
  ...props
}: ComponentProps<typeof ConnectorInfoPage> & { teamId: string }) {
  const [renaming, setRenaming] = useState<ConnectionNameEntry | null>(null)
  const names = useTeamConnectionNames(
    teamId,
    props.provider,
    connections.map(({ id }) => id),
  )

  return (
    <>
      <ConnectorInfoPage
        {...props}
        connections={connections.map((connection) => {
          const named = names?.get(connection.id)

          return {
            ...connection,
            info: { ...connection.info, name: namedLabel(connection.info.name, named) },
            inAppActions: named?.editable
              ? [
                  ...(connection.inAppActions ?? []),
                  { label: t('Rename'), onOpen: () => setRenaming(named) },
                ]
              : connection.inAppActions,
          }
        })}
      />
      <ConnectionRenameDialog
        connection={renaming}
        teamId={teamId}
        onClose={() => setRenaming(null)}
      />
    </>
  )
}
