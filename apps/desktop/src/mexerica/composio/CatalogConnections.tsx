import { useMemo, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { ConnectionRename } from '../ConnectionRename'
import { useConnectionNames } from '../use-connection-names'

import { CatalogProjectDialog } from './CatalogProjectDialog'
import { CatalogQueryCards, isQueryCatalogCard } from './CatalogQueryCards'
import { catalogNameService, catalogStartRoute } from './contract'
import {
  useCatalogCapabilities,
  useCatalogConnectionReturn,
  useCatalogConnections,
  useCatalogServices,
  useRemoveCatalogConnection,
  useStartCatalogConnection,
} from './use-catalog'

import type { ConnectionNameTarget } from '../connection-names'
import type { CatalogAuthState, CatalogConnection, CatalogService } from './contract'

function authLabel(state: CatalogAuthState) {
  if (state === 'composio_managed') return t('Connects with sign-in')
  if (state === 'personal_key') return t('Connects with your key')

  return t('Needs setup')
}

function ServiceLogo({ service }: { service: Pick<CatalogService, 'name' | 'logoUrl'> }) {
  const [failed, setFailed] = useState(false)

  return (
    <span className="flex h-9 w-9 flex-none items-center justify-center overflow-hidden rounded-lg border border-line-control/55 bg-surface text-[13px] font-medium text-secondary">
      {service.logoUrl && !failed ? (
        <img
          src={service.logoUrl}
          alt=""
          referrerPolicy="no-referrer"
          className="h-5 w-5 object-contain"
          onError={() => setFailed(true)}
        />
      ) : (
        service.name.slice(0, 1).toUpperCase()
      )}
    </span>
  )
}

function CatalogPicker({
  teamId,
  open,
  onClose,
}: {
  teamId: string
  open: boolean
  onClose: () => void
}) {
  const [search, setSearch] = useState('')
  const [cursors, setCursors] = useState<string[]>([])
  const cursor = cursors.at(-1)
  const services = useCatalogServices(teamId, search.trim(), cursor)
  const start = useStartCatalogConnection(teamId)
  const page = services.data
  const visible = page?.items.filter((service) => !isQueryCatalogCard(service.slug))

  return (
    <Modal open={open} title={t('Add from the catalog')} onClose={onClose}>
      <div className="space-y-3 px-4 py-3">
        <InputGroup>
          <InputGroupInput
            aria-label={t('Search services')}
            placeholder={t('Search services')}
            maxLength={120}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
              setCursors([])
            }}
          />
        </InputGroup>
        <p className="text-[12px] text-secondary">
          {t(
            'You sign in on the service page; Mexerica never sees your password. New connections start with no Bot allowed.',
          )}
        </p>
        <div className="max-h-[360px] space-y-1 overflow-y-auto">
          {services.isPending && <p role="status">{t('Loading...')}</p>}
          {visible?.length === 0 && (
            <p className="text-[12.5px] text-tertiary">{t('No services match this search.')}</p>
          )}
          {visible?.map((service) => (
            <div key={service.slug} className="flex items-center gap-3 rounded-lg px-2 py-2">
              <ServiceLogo service={service} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium text-main">
                  {service.name}
                </span>
                <span className="block truncate text-[12px] text-secondary">
                  {authLabel(service.authState)}
                  {service.description && ` · ${service.description}`}
                </span>
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={service.authState !== 'composio_managed' || start.isPending}
                aria-label={t('Connect {name}', { name: service.name })}
                onClick={() => start.mutate({ toolkit: service.slug }, { onSuccess: onClose })}
              >
                {t('Connect')}
              </Button>
            </div>
          ))}
        </div>
        <div className="flex justify-between gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={cursors.length === 0}
            onClick={() => setCursors(cursors.slice(0, -1))}
          >
            {t('Previous')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!page?.nextCursor}
            onClick={() => page?.nextCursor && setCursors([...cursors, page.nextCursor])}
          >
            {t('Next')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function ConnectionRow({
  teamId,
  connection,
  rename,
  onRemove,
  onReconnect,
  onProject,
  busy,
}: {
  teamId: string
  connection: CatalogConnection
  rename: Parameters<typeof ConnectionRename>[0]['connection'] | undefined
  onRemove: () => void
  onReconnect?: () => void
  onProject?: () => void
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
        <h2 className="text-[13px] font-medium text-main">{t('Service catalog')}</h2>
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
                  busy={remove.isPending || start.isPending}
                  onRemove={() => setRemoving(connection)}
                  onReconnect={
                    catalogStartRoute(connection.toolkit, capabilities, connection.id)
                      ? () =>
                          start.mutate({ toolkit: connection.toolkit, reconnect: connection.id })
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
