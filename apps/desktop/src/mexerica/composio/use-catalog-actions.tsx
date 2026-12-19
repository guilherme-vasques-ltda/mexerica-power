import { useMemo, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { t } from '../../i18n'
import { useConnectionNames } from '../use-connection-names'

import { CatalogProjectDialog } from './CatalogProjectDialog'
import { catalogNameService, catalogStartRoute } from './contract'
import { teamScreens } from './team-contract'
import { useRemoveCatalogConnection, useStartCatalogConnection } from './use-catalog'
import { useRequestShare } from './use-team-connections'

import type { ConnectionNameTarget } from '../connection-names'
import type { CatalogCapabilities, CatalogConnection } from './contract'

/**
 * What a member can do with one of their Mexerica Plugins accounts: reconnect, confirm its
 * project, ask to share it and remove it, each asking first where it must. `dialogs` is mounted
 * once beside the rows.
 */
export function useCatalogActions(teamId: string, capabilities: CatalogCapabilities) {
  const [removing, setRemoving] = useState<CatalogConnection | null>(null)
  const [project, setProject] = useState<CatalogConnection | null>(null)
  const [sharing, setSharing] = useState<CatalogConnection | null>(null)
  const share = useRequestShare(teamId)
  const start = useStartCatalogConnection(teamId)
  const remove = useRemoveCatalogConnection(teamId)
  const shares = teamScreens(capabilities).shares && teamId !== ''

  const reconnect = (connection: CatalogConnection) =>
    catalogStartRoute(
      connection.toolkit,
      capabilities,
      connection.id,
      connection.key ? 'personal_key' : undefined,
    )
      ? () =>
          start.mutate({
            toolkit: connection.toolkit,
            reconnect: connection.id,
            ...(connection.key ? { key: true as const } : {}),
          })
      : undefined

  const confirmProject = (connection: CatalogConnection) =>
    connection.project === 'pending' &&
    connection.status === 'active' &&
    catalogStartRoute(connection.toolkit, capabilities)
      ? () => setProject(connection)
      : undefined

  const dialogs = (
    <>
      {project && capabilities.projectConnectors && (
        <CatalogProjectDialog
          key={project.id}
          teamId={teamId}
          connection={project}
          close={() => setProject(null)}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        title={t('Remove this connection?')}
        description={t(
          'Bots lose access to {name} right away, and the account is disconnected at the service.',
          { name: removing?.displayName ?? '' },
        )}
        confirmLabel={t('Remove')}
        destructive
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          const target = removing

          setRemoving(null)
          if (target) remove.mutate(target.id)
        }}
      />
      <ConfirmDialog
        open={sharing !== null}
        title={t('Ask to share with the team?')}
        description={t(
          'An administrator reviews {name}. Once approved, it becomes a team connection, and the Bots you allowed keep it.',
          { name: sharing?.displayName ?? '' },
        )}
        confirmLabel={t('Ask to share')}
        onClose={() => setSharing(null)}
        onConfirm={() => {
          const target = sharing

          setSharing(null)
          if (target) share.mutate(target.id)
        }}
      />
    </>
  )

  return {
    busy: remove.isPending || start.isPending || share.isPending,
    reconnect,
    confirmProject,
    share: shares ? setSharing : undefined,
    remove: setRemoving,
    dialogs,
  }
}

/** The names of the member's catalog connections, with each one's own rename target. */
export function useCatalogNames(teamId: string, rows: CatalogConnection[]) {
  const targets = useMemo<ConnectionNameTarget[]>(
    () =>
      [...new Set(rows.map(({ toolkit }) => toolkit))].map((toolkit) => ({
        kind: 'personal',
        service: catalogNameService(toolkit),
      })),
    [rows],
  )

  return useConnectionNames(
    teamId,
    targets,
    rows.map(({ id }) => id),
  )
}
