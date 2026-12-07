import { useMemo, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { useTeamRole } from '../../hooks/useTeamRole'
import { t } from '../../i18n'
import { ConnectionRename } from '../ConnectionRename'
import { useConnectionNames } from '../use-connection-names'

import { CatalogPicker } from './CatalogPicker'
import { ConnectionLogo } from './ConnectionLogo'
import { catalogNameService } from './contract'
import { ShareRequests } from './ShareRequests'
import { canMakePrivate, reconnectTarget, teamScreens } from './team-contract'
import { TeamMembersDialog } from './TeamMembersDialog'
import {
  useRemoveTeamConnection,
  useStartTeamConnection,
  useTeamConnections,
  useUnshareConnection,
} from './use-team-connections'

import type { ConnectionNameTarget } from '../connection-names'
import type { CatalogCapabilities } from './contract'
import type { TeamConnection } from './team-contract'

function statusLine(connection: TeamConnection, admin: TeamConnection['admin']) {
  if (connection.stopped) return t('Stopped, needs reconnecting')
  if (connection.status === 'needs_reconnect') return t('Reconnect required')
  if (!admin) return t('Shared by the team')
  const count = admin.memberAllowList.length

  return count === 0
    ? t('No member can use it yet')
    : t('Members who can use it: {count}', { count: String(count) })
}

/**
 * Team connections (MEP-96), shown only when the server announces them. An administrator
 * connects, chooses who may use each one and reviews the requests to share a member's own;
 * a member sees the ones that list them.
 */
export function TeamConnections({
  teamId,
  capabilities,
}: {
  teamId: string
  capabilities: CatalogCapabilities
}) {
  const screens = teamScreens(capabilities)
  const isAdmin = useTeamRole(teamId) === 'ADMINISTRATOR'
  const connections = useTeamConnections(teamId, screens.team)
  const [picking, setPicking] = useState(false)
  const [members, setMembers] = useState<TeamConnection | null>(null)
  const [removing, setRemoving] = useState<TeamConnection | null>(null)
  const [unsharing, setUnsharing] = useState<TeamConnection | null>(null)
  const start = useStartTeamConnection(teamId)
  const remove = useRemoveTeamConnection(teamId)
  const unshare = useUnshareConnection(teamId)
  const rows = connections ?? []
  const targets = useMemo<ConnectionNameTarget[]>(
    () =>
      [...new Set(rows.map(({ toolkit }) => toolkit))].map((toolkit) => ({
        kind: 'team',
        teamId,
        service: catalogNameService(toolkit),
        space: 'team',
      })),
    [rows, teamId],
  )
  const names = useConnectionNames(
    teamId,
    targets,
    rows.map(({ id }) => id),
  )
  const busy = start.isPending || remove.isPending || unshare.isPending

  if (!screens.team || !Array.isArray(connections)) return null
  if (!isAdmin && rows.length === 0) return null

  return (
    <div className="mt-5">
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <h3 className="text-[12.5px] font-medium text-main">{t('Team connections')}</h3>
        {isAdmin && (
          <Button type="button" size="sm" variant="secondary" onClick={() => setPicking(true)}>
            {t('Connect for the team')}
          </Button>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="px-2 py-2 text-[12.5px] text-tertiary">
          {t('Connect an account for the whole team, then choose who can use it.')}
        </p>
      ) : (
        <div className="-mx-2">
          {rows.map((connection) => {
            const label = names?.get(connection.id)?.displayName ?? connection.displayName
            const admin = isAdmin ? connection.admin : undefined
            const rename = admin && !connection.stopped ? names?.get(connection.id) : undefined

            return (
              <div key={connection.id} className="flex items-center gap-3 rounded-lg px-2 py-2">
                <ConnectionLogo
                  teamId={teamId}
                  toolkit={connection.toolkit}
                  name={connection.serviceName}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium text-main">
                    {label}
                  </span>
                  <span className="block truncate text-[12px] text-secondary">
                    {`${connection.serviceName} · ${statusLine(connection, admin)}`}
                  </span>
                </span>
                {admin && (connection.stopped || connection.status === 'needs_reconnect') && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      start.mutate({
                        toolkit: connection.toolkit,
                        reconnect: reconnectTarget(connection, capabilities),
                      })
                    }
                  >
                    {t('Reconnect')}
                  </Button>
                )}
                {admin && !connection.stopped && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    aria-label={t('Who can use {name}', { name: label })}
                    onClick={() => setMembers(connection)}
                  >
                    {t('Members')}
                  </Button>
                )}
                {rename && <ConnectionRename connection={rename} teamId={teamId} />}
                {canMakePrivate(connection, capabilities) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => setUnsharing(connection)}
                  >
                    {t('Make private')}
                  </Button>
                )}
                {admin && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    aria-label={t('Remove {name}', { name: label })}
                    onClick={() => setRemoving(connection)}
                  >
                    {t('Remove')}
                  </Button>
                )}
              </div>
            )
          })}
        </div>
      )}
      {isAdmin && screens.shares && <ShareRequests teamId={teamId} />}
      {picking && isAdmin && (
        <CatalogPicker teamId={teamId} open space="team" onClose={() => setPicking(false)} />
      )}
      {members?.admin && (
        <TeamMembersDialog
          key={members.id}
          teamId={teamId}
          connection={members}
          admin={members.admin}
          onClose={() => setMembers(null)}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        title={t('Remove this team connection?')}
        description={t(
          'Every member loses access to {name} right away, and the account is disconnected at the service.',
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
        open={unsharing !== null}
        title={t('Make this connection private?')}
        description={t(
          '{name} goes back to the member who shared it. Other members stop using it right away.',
          { name: unsharing?.displayName ?? '' },
        )}
        confirmLabel={t('Make private')}
        onClose={() => setUnsharing(null)}
        onConfirm={() => {
          const target = unsharing

          setUnsharing(null)
          if (target) unshare.mutate(target.id)
        }}
      />
    </div>
  )
}
