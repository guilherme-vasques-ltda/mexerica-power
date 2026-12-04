import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { t } from '../i18n'
import { queryClient } from '../lib/query/client'
import { queryKeys } from '../lib/query/keys'
import { ConnectorInfoPage } from '../views/connector-info/ConnectorInfoPage'

import { loadScreenBindings } from './connection-name-bindings'
import { useTeamConnectionNames } from './connection-name-surfaces'
import { namedLabel } from './connection-names'
import { ConnectionRenameDialog } from './ConnectionRename'

import type { ConnectionNameEntry } from './use-connection-names'
import type { ComponentProps } from 'react'

/**
 * The connector page with each connection's name and number, and Rename where the server allows
 * it. A screen entry backed by one binding shows that binding's name; one backed by several
 * keeps its label and offers Rename for each. Without the names API the page is exactly the one
 * it wraps.
 */
export function NamedConnectorInfoPage({
  teamId,
  connections,
  ...props
}: ComponentProps<typeof ConnectorInfoPage> & { teamId: string }) {
  const [renaming, setRenaming] = useState<ConnectionNameEntry | null>(null)
  const screenIds = connections.map(({ id }) => id)
  const bindings = useQuery(
    {
      queryKey: [
        ...queryKeys.team(teamId),
        'connection-names',
        'bindings',
        props.provider,
        screenIds.join(','),
      ],
      queryFn: () => loadScreenBindings(teamId, props.provider).then((value) => value ?? null),
    },
    queryClient,
  )
  const names = useTeamConnectionNames(
    teamId,
    props.provider,
    bindings.data instanceof Map ? [...bindings.data.values()].flat() : screenIds,
  )
  const entriesFor = (id: string): ConnectionNameEntry[] => {
    if (!names || !bindings.isSuccess) return []
    if (bindings.data === 'all-rows') return id === props.provider ? [...names.values()] : []
    const ids = bindings.data ? (bindings.data.get(id) ?? []) : [id]

    return ids.flatMap((bindingId) => names.get(bindingId) ?? [])
  }

  return (
    <>
      <ConnectorInfoPage
        {...props}
        connections={connections.map((connection) => {
          const entries = entriesFor(connection.id)
          const single = entries.length === 1 ? entries[0] : undefined
          const editable = entries.filter((entry) => entry.editable)

          return {
            ...connection,
            info: {
              ...connection.info,
              name: namedLabel(
                connection.info.name,
                entries.length > 0
                  ? { displayName: entries.map(({ displayName }) => displayName).join(', ') }
                  : undefined,
              ),
            },
            inAppActions:
              editable.length > 0
                ? [
                    ...(connection.inAppActions ?? []),
                    ...editable.map((entry) => ({
                      label: single ? t('Rename') : t('Rename {name}', { name: entry.displayName }),
                      onOpen: () => setRenaming(entry),
                    })),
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
