import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { catalogConnectionKey } from '../chat-connect/contract'
import { ConnectorAccountsPage } from '../connector-accounts/ConnectorAccountsPage'
import { LogoFrame } from '../connector-accounts/LogoFrame'
import { useOwnBots } from '../connector-accounts/use-own-bots'
import { usePolicyAccess } from '../connector-accounts/use-policy-access'
import { useConnectionRename } from '../use-connection-names'

import { catalogServiceText } from './catalog-text'
import { CatalogNotice } from './CatalogNotice'
import { ConnectionBots } from './ConnectionBots'
import { ConnectionLogo } from './ConnectionLogo'
import { NewAccountBots } from './NewAccountBots'
import { useCatalogActions, useCatalogNames } from './use-catalog-actions'
import { accountsUnread, unreadable, useCatalogConnectionsQuery } from './use-catalog'

import type { AccountView, OwnBot } from '../connector-accounts/types'
import type { BotAccessChoice } from '../../../shared/mexerica/bot-access'
import type { CatalogCapabilities, CatalogConnection } from './contract'
import type { ReactNode } from 'react'

const automaticName = (row: CatalogConnection) =>
  row.number === null ? row.serviceName : `${row.serviceName} ${row.number}`

function statusOf(row: CatalogConnection) {
  if (row.status === 'needs_reconnect') return { text: t('Reconnect required'), attention: true }

  return { text: row.project === 'bound' ? t('Project confirmed') : t('Connected') }
}

function useAccountViews(
  teamId: string,
  caps: CatalogCapabilities,
  rows: CatalogConnection[],
  access: ReturnType<typeof usePolicyAccess>,
  bots: OwnBot[],
) {
  const actions = useCatalogActions(teamId, caps)
  const names = useCatalogNames(teamId, rows)
  const rename = useConnectionRename(teamId)
  const button = (label: string, onClick: () => void) => (
    <Button
      key={label}
      type="button"
      size="sm"
      variant="secondary"
      disabled={actions.busy}
      onClick={onClick}
    >
      {label}
    </Button>
  )

  const views = rows.map((row): AccountView => {
    const named = names?.get(row.id)
    const name = named?.displayName ?? row.displayName
    const reconnect = row.status === 'needs_reconnect' ? actions.reconnect(row) : undefined
    const project = actions.confirmProject(row)
    const share =
      actions.share && row.status === 'active' && row.shareable !== false
        ? actions.share
        : undefined
    const key = catalogConnectionKey(row.id)

    const accessFor = access.knows(key) ? access.accessFor(key) : undefined

    return {
      key: row.id,
      name,
      detail: row.identity && row.identity !== name ? row.identity : null,
      status: statusOf(row),
      ...(named?.editable && {
        rename: {
          defaultName: automaticName(row),
          onSave: (label: string) =>
            rename.mutateAsync({
              target: named.target,
              change: { id: row.id, name: label || null, revision: named.revision },
            }),
        },
      }),
      actions: [
        reconnect && button(t('Reconnect'), reconnect),
        project && button(t('Confirm project'), project),
        share && button(t('Share with the team'), () => share(row)),
      ].filter(Boolean) as ReactNode[],
      disconnect: { disabled: actions.busy, onClick: () => actions.remove(row) },
      ...(caps.botAccess &&
        !row.olderRecord && {
          bots: (
            <ConnectionBots
              teamId={teamId}
              id={row.id}
              account={{ name, ...(accessFor && { access: accessFor }) }}
              bots={bots}
            />
          ),
        }),
      ...(accessFor
        ? { access: accessFor }
        : {
            note: t('Each connection starts with no Bot allowed. Allow it per Bot in Bot details.'),
          }),
      ...(row.shareable === false && {
        extra: (
          <p className="text-[12px] text-tertiary">
            {t('Account brought over from the direct Google connection: it stays only with you.')}
          </p>
        ),
      }),
    }
  })

  return { views, busy: actions.busy, dialogs: actions.dialogs }
}

/**
 * A Mexerica Plugins service's page in Connectors: each of the member's accounts in it with its
 * name, the Bots allowed on it and its own remove, and connecting another account.
 */
export function CatalogServicePage({
  teamId,
  caps,
  slug,
  name,
  logoUrl,
  keyed,
  busy,
  addLabel,
  onAdd,
  notice,
}: {
  teamId: string
  caps: CatalogCapabilities
  slug: string
  name: string
  logoUrl?: string | null
  keyed: boolean
  busy: boolean
  addLabel?: string
  /** With `bots`, who will use the new account, confirmed by its owner. */
  onAdd: (bots?: BotAccessChoice, onStarted?: () => void) => void
  notice?: ReactNode
}) {
  const accounts = useCatalogConnectionsQuery(teamId, true)
  const failed = unreadable(accounts)
  const rows = (accounts.data ?? []).filter(({ toolkit }) => toolkit === slug)
  const bots = useOwnBots(teamId)
  const access = usePolicyAccess(teamId, rows.length > 0 ? bots : [])
  const { views, dialogs, busy: acting } = useAccountViews(teamId, caps, rows, access, bots)
  const [asking, setAsking] = useState(false)
  const logo = (size: number) => (
    <LogoFrame size={size}>
      {(inner) => (
        <ConnectionLogo teamId={teamId} toolkit={slug} name={name} logoUrl={logoUrl} size={inner} />
      )}
    </LogoFrame>
  )

  return (
    <ConnectorAccountsPage
      logo={logo(40)}
      smallLogo={logo(28)}
      name={name}
      source="plugins"
      description={catalogServiceText({ slug, authState: 'composio_managed' })}
      notice={
        <>
          {failed && (
            <CatalogNotice texts={[accountsUnread()]} retry={() => void accounts.refetch()} />
          )}
          {notice}
        </>
      }
      accounts={views}
      bots={bots}
      add={{
        disabled: busy || acting,
        onClick: caps.botAccess ? () => setAsking(true) : () => onAdd(),
        ...(rows.length === 0 && addLabel ? { label: addLabel } : {}),
      }}
      adding={
        asking && (
          <NewAccountBots
            teamId={teamId}
            name={name}
            bots={bots}
            busy={busy || acting}
            onConfirm={(choice) => onAdd(choice, () => setAsking(false))}
            onCancel={() => setAsking(false)}
          />
        )
      }
      empty={
        failed
          ? undefined
          : accounts.data === undefined
            ? t('Loading…')
            : t('No account connected yet.')
      }
      footnote={
        caps.botAccess
          ? t('You choose which Bots use each account.')
          : t('Each account starts with no Bot allowed.')
      }
    >
      {keyed && (
        <p className="text-[12px] text-secondary">
          {t(
            'Services that use your own key ask for it on the service page. Mexerica never sees it.',
          )}
        </p>
      )}
      {dialogs}
      {access.confirm}
    </ConnectorAccountsPage>
  )
}
