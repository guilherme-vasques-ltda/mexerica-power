import { useMemo, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ConnectionRename } from '../ConnectionRename'
import { useConnectionNames } from '../use-connection-names'

import { ConnectionLogo } from './ConnectionLogo'
import { CatalogProjectDialog } from './CatalogProjectDialog'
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
import type { CatalogCapabilities, CatalogConnection } from './contract'

function ConnectionRow({
  teamId,
  connection,
  rename,
  onRemove,
  onReconnect,
  onProject,
  onShare,
  busy,
  logoUrl,
}: {
  teamId: string
  connection: CatalogConnection
  logoUrl?: string | null
  rename: Parameters<typeof ConnectionRename>[0]['connection'] | undefined
  onRemove: () => void
  onReconnect?: () => void
  onProject?: () => void
  onShare?: () => void
  busy: boolean
}) {
  const label = rename?.displayName ?? connection.displayName
  const account = connection.identity && connection.identity !== label ? connection.identity : null
  const state =
    connection.status === 'needs_reconnect'
      ? t('Reconnect required')
      : connection.project === 'bound'
        ? t('Project confirmed')
        : t('Only me')

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg px-2 py-2">
      <ConnectionLogo
        teamId={teamId}
        toolkit={connection.toolkit}
        name={connection.serviceName}
        logoUrl={logoUrl}
      />
      <span className="min-w-[10rem] flex-1">
        <span className="block truncate text-[13.5px] font-medium text-main">{label}</span>
        <span className="block truncate text-[12px] text-secondary">
          {[connection.serviceName, account, state].filter(Boolean).join(' · ')}
        </span>
        {connection.shareable === false && (
          <span className="block text-[12px] text-tertiary">
            {t('Account brought over from the direct Google connection: it stays only with you.')}
          </span>
        )}
      </span>
      <span className="flex flex-wrap items-center gap-2">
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
        {onShare && connection.status === 'active' && connection.shareable !== false && (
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
      </span>
    </div>
  )
}

/** The member's catalog connections, each renamed, shared, reconnected or removed in place. */
export function CatalogConnectionList({
  teamId,
  capabilities,
  rows,
  logoUrl,
}: {
  teamId: string
  capabilities: CatalogCapabilities
  rows: CatalogConnection[]
  /** The service's logo, when every row is one service. */
  logoUrl?: string | null
}) {
  const [removing, setRemoving] = useState<CatalogConnection | null>(null)
  const [project, setProject] = useState<CatalogConnection | null>(null)
  const [sharing, setSharing] = useState<CatalogConnection | null>(null)
  const share = useRequestShare(teamId)
  const shares = teamScreens(capabilities).shares
  const start = useStartCatalogConnection(teamId)
  const remove = useRemoveCatalogConnection(teamId)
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

  return (
    <>
      <div className="-mx-2">
        {rows.map((connection) => (
          <ConnectionRow
            key={connection.id}
            teamId={teamId}
            connection={connection}
            logoUrl={logoUrl}
            rename={names?.get(connection.id)}
            busy={remove.isPending || start.isPending || share.isPending}
            onShare={shares && teamId ? () => setSharing(connection) : undefined}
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
}

/**
 * Handles the browser coming back from a catalog sign-in. Mount it once on each screen that can
 * start one, so the result is announced and another account can be kept as new.
 */
export function CatalogReturn({ teamId }: { teamId: string }) {
  const capabilities = useCatalogCapabilities(teamId)
  const enabled = capabilities?.connections === true
  const rows = useCatalogConnections(teamId, enabled) ?? []
  const back = useCatalogConnectionReturn(teamId, enabled)
  const otherAccountOrigin = back.otherAccount
    ? (rows.find(({ id }) => id === back.otherAccount?.reconnect)?.displayName ??
      rows.find(({ toolkit }) => toolkit === back.otherAccount?.toolkit)?.serviceName ??
      back.otherAccount.toolkit)
    : ''

  return (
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
  )
}

/**
 * The member's Mexerica Plugins connections in Manage connections, shown only when the server
 * announces them. New services are added from the Connectors grid.
 */
export function CatalogConnections({ teamId }: { teamId: string }) {
  const capabilities = useCatalogCapabilities(teamId)
  const enabled = capabilities?.connections === true
  const connections = useCatalogConnections(teamId, enabled)

  if (!capabilities || !enabled || !Array.isArray(connections)) return null

  return (
    <section className="mt-6">
      <div className="mb-1.5 flex items-baseline justify-between gap-3 border-b border-line-control/55 pb-2.5">
        <h2 className="text-[13px] font-medium text-main">{t('Mexerica Plugins')}</h2>
      </div>
      {connections.length === 0 ? (
        <p className="px-2 py-2 text-[12.5px] text-tertiary">
          {t('Connect other services with your own account. Allow each Bot in Bot details.')}
        </p>
      ) : (
        <>
          <CatalogConnectionList teamId={teamId} capabilities={capabilities} rows={connections} />
          <p className="mt-1 text-[12px] text-tertiary">
            {t('Each connection starts with no Bot allowed. Allow it per Bot in Bot details.')}
          </p>
        </>
      )}
      <TeamConnections teamId={teamId} capabilities={capabilities} />
      <CatalogReturn teamId={teamId} />
    </section>
  )
}
