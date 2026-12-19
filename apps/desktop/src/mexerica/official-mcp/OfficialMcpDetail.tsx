import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { InlineRename } from '../../components/ui/inline-rename'
import { t } from '../../i18n'

import { officialMcpDescription } from './copy'
import { OfficialMcpLogo } from './logos/OfficialMcpLogo'
import { BotSwitches } from './OfficialMcpBots'
import { useOwnBots, useRenameOfficialMcp } from './use-official-mcp'

import type {
  OfficialMcpConnection,
  OfficialMcpProvider,
} from '../../../shared/mexerica/official-mcp'
import type { Bot } from './use-official-mcp'
import type { OfficialMcpCardsState } from './use-official-mcp-cards'

function AccountCard({
  state,
  provider,
  account,
  bots,
  onDisconnect,
}: {
  state: OfficialMcpCardsState
  provider: OfficialMcpProvider
  account: OfficialMcpConnection
  bots: Bot[]
  onDisconnect: () => void
}) {
  const rename = useRenameOfficialMcp(state.teamId)
  const [editing, setEditing] = useState(false)
  const name = account.name ?? provider.name
  const reconnect = account.status === 'reconnect'

  return (
    <li className="space-y-3 rounded-xl border border-line-control/60 bg-surface-sheet px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <OfficialMcpLogo id={provider.id} size={28} />
        <span className="min-w-[10rem] flex-1">
          <span className="flex min-w-0">
            <InlineRename
              value={name}
              defaultName={provider.name}
              canEdit={account.id !== undefined}
              editing={editing}
              onEditingChange={setEditing}
              maxLength={64}
              errorTitle={t('Could not rename connection')}
              ariaLabel={t('Connection name')}
              className="text-[14px] font-medium text-main"
              onSave={(label) =>
                account.id
                  ? rename.mutateAsync({ id: provider.id, connection: account.id, name: label })
                  : Promise.resolve()
              }
            />
          </span>
          <span
            className={
              reconnect ? 'block text-[12px] text-warning' : 'block text-[12px] text-secondary'
            }
          >
            {reconnect ? t('Sign in again') : t('Connected')}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          {reconnect && provider.available && (
            <Button
              type="button"
              size="sm"
              disabled={state.busy}
              onClick={() =>
                state.signIn(provider, account.id ? { connection: account.id } : undefined)
              }
            >
              {t('Sign in again')}
            </Button>
          )}
          {account.id !== undefined && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              aria-label={t('Rename {name}', { name })}
              onClick={() => setEditing(true)}
            >
              {t('Rename')}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={state.busy}
            aria-label={t('Disconnect {name}', { name })}
            onClick={onDisconnect}
          >
            {t('Disconnect')}
          </Button>
        </span>
      </div>
      {account.id !== undefined && account.name !== undefined ? (
        <BotSwitches
          state={state}
          provider={provider}
          account={{ ...account, id: account.id, name: account.name }}
          bots={bots}
        />
      ) : (
        <p className="text-[12.5px] text-tertiary">
          {t('It works in your own conversations. Bots cannot use it yet.')}
        </p>
      )}
    </li>
  )
}

/**
 * A connector's page in Connectors: what it is, each account of the person with its name, the
 * Bots allowed on it and its own disconnect, and connecting another account. On a server with one
 * account per provider it shows that one, without names, Bots or another account.
 */
export function OfficialMcpDetail({
  state,
  provider,
}: {
  state: OfficialMcpCardsState
  provider: OfficialMcpProvider
}) {
  const bots = useOwnBots(state.teamId)
  const [leaving, setLeaving] = useState<OfficialMcpConnection | null>(null)
  const several = provider.connections !== undefined
  const accounts = provider.connections ?? (provider.connection ? [provider.connection] : [])
  const canAdd = provider.available && (several || accounts.length === 0)

  return (
    <div className="space-y-5 px-6 pb-8 pt-2 selectable">
      <div className="flex items-start gap-3">
        <OfficialMcpLogo id={provider.id} size={40} />
        <div className="min-w-0 space-y-1">
          <h2 className="text-[18px] font-semibold text-main">{provider.name}</h2>
          <p className="text-[13.5px] text-secondary">{officialMcpDescription(provider.id)}</p>
        </div>
      </div>
      {!provider.available && (
        <div className="plugin-notice" role="status">
          <p className="font-medium text-main">{t('Not turned on yet')}</p>
          <p>
            {t(
              'An administrator needs to turn on {name} on this server. Then you sign in here with your own {name} account.',
              { name: provider.name },
            )}
          </p>
        </div>
      )}
      {(provider.available || accounts.length > 0) && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-control/55 pb-2.5">
            <h3 className="text-[13px] font-medium text-main">{t('Connected accounts')}</h3>
            {canAdd && (
              <Button
                type="button"
                size="sm"
                variant={accounts.length === 0 ? 'primary' : 'secondary'}
                disabled={state.busy}
                onClick={() => state.signIn(provider, several ? { add: true } : undefined)}
              >
                {accounts.length === 0 ? t('Connect') : t('Connect another account')}
              </Button>
            )}
          </div>
          {accounts.length === 0 ? (
            <p className="text-[12.5px] text-tertiary">
              {t('No account connected yet. Sign in with your own {name} account.', {
                name: provider.name,
              })}
            </p>
          ) : (
            <ul className="space-y-3">
              {accounts.map((account) => (
                <AccountCard
                  key={account.id ?? account.createdAt}
                  state={state}
                  provider={provider}
                  account={account}
                  bots={bots}
                  onDisconnect={() => setLeaving(account)}
                />
              ))}
            </ul>
          )}
          {several && accounts.length > 0 && (
            <p className="text-[12px] text-tertiary">
              {t(
                'Each account starts with no Bot allowed. Bots only read: nothing is changed in your account.',
              )}
            </p>
          )}
        </section>
      )}
      <ConfirmDialog
        open={leaving !== null}
        title={t('Disconnect {name}?', { name: leaving?.name ?? provider.name })}
        description={t(
          'Bots lose access to this account right away. Your other {service} accounts stay connected.',
          { service: provider.name },
        )}
        confirmLabel={t('Disconnect')}
        destructive
        onClose={() => setLeaving(null)}
        onConfirm={() => {
          const target = leaving

          setLeaving(null)
          if (target) {
            state.disconnect(
              provider,
              target.id ? { connection: target.id, name: target.name ?? provider.name } : undefined,
            )
          }
        }}
      />
    </div>
  )
}
