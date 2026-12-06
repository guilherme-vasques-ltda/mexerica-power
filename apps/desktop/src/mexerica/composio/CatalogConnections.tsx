import { useMemo, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ConnectionRename } from '../ConnectionRename'
import { useConnectionNames } from '../use-connection-names'

import { CatalogPicker, ServiceLogo } from './CatalogPicker'
import { CatalogProjectDialog } from './CatalogProjectDialog'
import { CatalogQueryCards } from './CatalogQueryCards'
import { catalogNameService, catalogStartRoute } from './contract'
import { teamScreens } from './team-contract'
import { TeamConnections } from './TeamConnections'
import {
  useCatalogCapabilities,
  useCatalogConnectionReturn,
  useCatalogConnections,
  useRemoveCatalogConnection,
  useStartCatalogConnection,
} from './use-catalog'
import { useRequestShare } from './use-team-connections'

import type { ConnectionNameTarget } from '../connection-names'
import type { CatalogConnection } from './contract'

function ConnectionRow({
  teamId,
  connection,
  rename,
  onRemove,
  onReconnect,
  onProject,
  onShare,
  busy,
}: {
  teamId: string
  connection: CatalogConnection
  rename: Parameters<typeof ConnectionRename>[0]['connection'] | undefined
  onRemove: () => void
  onReconnect?: () => void
  onProject?: () => void
  onShare?: () => void
  busy: boolean
}) {
  const label = rename?.displayName ?? connection.displayName

  return (
    <div className="flex items-center gap-3 rounded-lg px-2 py-2">
      <ServiceLogo service={{ name: connection.serviceName, logoUrl: null }} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium text-main">{label}</span>
        <span className="block truncate text-[12px] text-secondary">
          {connection.status === 'needs_reconnect'
            ? `${connection.serviceName} · ${t('Reconnect required')}`
            : `${connection.serviceName} · ${connection.project === 'bound' ? t('Project confirmed') : t('Only me')}`}
        </span>
      </span>
      {onReconnect && connection.status === 'needs_reconnect' && (
        <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={onReconnect}>
          {t('Reconnect')}
        </Button>
      )}
      {onProject && (
        <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={onProject}>
          {t('Confirm project')}
        </Button>
      )}
      {rename && <ConnectionRename connection={rename} teamId={teamId} />}
      {onShare && connection.status === 'active' && (
        <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={onShare}>
          {t('Share with the team')}
        </Button>
      )}
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={busy}
        aria-label={t('Remove {name}', { name: label })}
        onClick={onRemove}
      >
        {t('Remove')}
      </Button>
    </div>
  )
}

/**
 * Services from the Composio catalog, shown only when the server announces it. Each connection
 * is the member's own, named and numbered like any other; Bots get it from Bot details.
 */
export function CatalogConnections({ teamId }: { teamId: string }) {
  const capabilities = useCatalogCapabilities(teamId)
  const enabled = capabilities?.connections === true
  const connections = useCatalogConnections(teamId, enabled)
  const [picking, setPicking] = useState(false)
  const [removing, setRemoving] = useState<CatalogConnection | null>(null)
  const [project, setProject] = useState<CatalogConnection | null>(null)
  const [sharing, setSharing] = useState<CatalogConnection | null>(null)
  const share = useRequestShare(teamId)
  const shares = teamScreens(capabilities).shares
  const start = useStartCatalogConnection(teamId)
  const remove = useRemoveCatalogConnection(teamId)
  const back = useCatalogConnectionReturn(teamId, enabled)
  const rows = connections ?? []
  const targets = useMemo<ConnectionNameTarget[]>(
    () =>
      [...new Set(rows.map(({ toolkit }) => toolkit))].map((toolkit) => ({
        kind: 'personal',
        service: catalogNameService(toolkit),
      })),
    [rows],
  )
  const names = useConnectionNames(
    teamId,
    targets,
    rows.map(({ id }) => id),
  )

  const showConnections = enabled && Array.isArray(connections)

  if (!capabilities || (!showConnections && !capabilities.mcpQueryProfiles?.length)) return null
  const otherAccountOrigin = back.otherAccount
    ? (rows.find(({ id }) => id === back.otherAccount?.reconnect)?.displayName ??
      rows.find(({ toolkit }) => toolkit === back.otherAccount?.toolkit)?.serviceName ??
      back.otherAccount.toolkit)
    : ''

  return (
    <section className="mt-6">
      <div className="mb-1.5 flex items-baseline justify-between gap-3 border-b border-line-control/55 pb-2.5">
        <h2 className="text-[13px] font-medium text-main">{t('Mexerica Plugins')}</h2>
        {showConnections && (
          <Button type="button" size="sm" variant="secondary" onClick={() => setPicking(true)}>
            {t('Add from the catalog')}
          </Button>
        )}
      </div>
      <CatalogQueryCards
        caps={capabilities}
        busy={start.isPending}
        connect={(toolkit) => start.mutate({ toolkit })}
      />
      {showConnections &&
        (rows.length === 0 ? (
          <p className="px-2 py-2 text-[12.5px] text-tertiary">
            {t('Connect other services with your own account. Allow each Bot in Bot details.')}
          </p>
        ) : (
          <>
            <div className="-mx-2">
              {rows.map((connection) => (
                <ConnectionRow
                  key={connection.id}
                  teamId={teamId}
                  connection={connection}
                  rename={names?.get(connection.id)}
                  busy={remove.isPending || start.isPending || share.isPending}
                  onShare={shares ? () => setSharing(connection) : undefined}
                  onRemove={() => setRemoving(connection)}
                  onReconnect={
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
                  }
                  onProject={
                    connection.project === 'pending' &&
                    connection.status === 'active' &&
                    catalogStartRoute(connection.toolkit, capabilities)
                      ? () => setProject(connection)
                      : undefined
                  }
                />
              ))}
            </div>
            <p className="mt-1 text-[12px] text-tertiary">
              {t('Each connection starts with no Bot allowed. Allow it per Bot in Bot details.')}
            </p>
          </>
        ))}
      {showConnections && <TeamConnections teamId={teamId} capabilities={capabilities} />}
      {picking && showConnections && (
        <CatalogPicker teamId={teamId} open onClose={() => setPicking(false)} />
      )}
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
      <ConfirmDialog
        open={back.otherAccount !== null}
        title={t('Another account was connected')}
        description={`${otherAccountOrigin} · ${t(
          'The account that came back is not the one you were reconnecting. Add it as a new connection?',
        )}`}
        confirmLabel={t('Add as new')}
        onClose={() => void back.discard()}
        onConfirm={() => void back.keepAsNew()}
      />
    </section>
  )
}
