import clsx from 'clsx'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { InlineRename } from '../../components/ui/inline-rename'
import { t } from '../../i18n'
import { OfficialMcpLogo } from '../official-mcp/logos/OfficialMcpLogo'

import { networkName, networkStatus, ottoDescription } from './copy'
import { BotSwitches } from './OttoBots'
import { ConnectForm } from './OttoConnectForm'
import { useOwnBots, useDisconnectOtto, useRefreshOtto, useRenameOtto } from './use-otto'

import type { OttoAccount, OttoState } from '../../../shared/mexerica/otto'
import type { Bot } from './use-otto'

function AccountCard({
  teamId,
  account,
  bots,
  onDisconnect,
}: {
  teamId: string
  account: OttoAccount
  bots: Bot[]
  onDisconnect: () => void
}) {
  const rename = useRenameOtto(teamId)
  const update = useRefreshOtto(teamId)
  const [editing, setEditing] = useState(false)
  const reconnect = account.status === 'reconnect'
  const who = [account.accountName, account.accountEmail].filter(Boolean).join(' · ')

  return (
    <li className="space-y-3 rounded-xl border border-line-control/60 bg-surface-sheet px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <OfficialMcpLogo id="otto" size={28} />
        <span className="min-w-[10rem] flex-1">
          <span className="flex min-w-0">
            <InlineRename
              value={account.name}
              defaultName="Otto"
              canEdit
              editing={editing}
              onEditingChange={setEditing}
              maxLength={64}
              errorTitle={t('Could not rename connection')}
              ariaLabel={t('Connection name')}
              className="text-[14px] font-medium text-main"
              onSave={(name) => rename.mutateAsync({ id: account.id, name })}
            />
          </span>
          <span
            className={clsx('block text-[12px]', reconnect ? 'text-warning' : 'text-secondary')}
          >
            {reconnect
              ? t('The key stopped working. Disconnect and paste a new one.')
              : who || t('Connected')}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={update.isPending}
            onClick={() => update.mutate(account.id)}
          >
            {t('Update')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            aria-label={t('Rename {name}', { name: account.name })}
            onClick={() => setEditing(true)}
          >
            {t('Rename')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            aria-label={t('Disconnect {name}', { name: account.name })}
            onClick={onDisconnect}
          >
            {t('Disconnect')}
          </Button>
        </span>
      </div>
      <div className="space-y-1.5">
        <p className="text-[12.5px] font-medium text-secondary">{t('Networks in this account')}</p>
        <ul className="flex flex-wrap gap-2">
          {account.networks.map((network) => (
            <li
              key={network.network}
              className={clsx(
                'rounded-full border px-2.5 py-0.5 text-[12px]',
                network.status === 'active'
                  ? 'border-line-control/60 text-main'
                  : 'border-warning/50 text-warning',
              )}
            >
              {networkName(network.network)}
              {network.handle ? ` @${network.handle}` : ''} · {networkStatus(network.status)}
            </li>
          ))}
          {account.pages.map((page) => (
            <li
              key={page.id}
              className="rounded-full border border-line-control/60 px-2.5 py-0.5 text-[12px] text-main"
            >
              {t('LinkedIn page')} · {page.name}
            </li>
          ))}
          {account.networks.length === 0 && account.pages.length === 0 && (
            <li className="text-[12.5px] text-tertiary">
              {t('No network connected in Otto yet. Connect them in Otto, under Integrations.')}
            </li>
          )}
        </ul>
        {!account.canPublish && (
          <p className="text-[12px] text-tertiary">
            {t(
              'This key cannot publish or schedule. Create a key with publishing in Otto to allow it.',
            )}
          </p>
        )}
      </div>
      <BotSwitches teamId={teamId} account={account} bots={bots} />
    </li>
  )
}

/** Otto's page in Connectors: connect with a key, each account with its networks and Bots. */
export function OttoPage({ teamId, state }: { teamId: string; state: OttoState }) {
  const bots = useOwnBots(teamId)
  const disconnect = useDisconnectOtto(teamId)
  const [leaving, setLeaving] = useState<OttoAccount | null>(null)
  const accounts = state.accounts
  const canAdd = state.available && accounts.length < state.maxAccounts

  return (
    <div className="space-y-5 px-6 pb-8 pt-2 selectable">
      <div className="flex items-start gap-3">
        <OfficialMcpLogo id="otto" size={40} />
        <div className="min-w-0 space-y-1">
          <h2 className="text-[18px] font-semibold text-main">Otto</h2>
          <p className="text-[13.5px] text-secondary">{ottoDescription()}</p>
        </div>
      </div>
      {!state.available && (
        <div className="plugin-notice" role="status">
          <p className="font-medium text-main">{t('Turned off on this server')}</p>
          <p>{t('An administrator turned off Otto on this server.')}</p>
        </div>
      )}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-control/55 pb-2.5">
          <h3 className="text-[13px] font-medium text-main">{t('Connected accounts')}</h3>
        </div>
        {accounts.length === 0 ? (
          <p className="text-[12.5px] text-tertiary">{t('No account connected yet.')}</p>
        ) : (
          <ul className="space-y-3">
            {accounts.map((account) => (
              <AccountCard
                key={account.id}
                teamId={teamId}
                account={account}
                bots={bots}
                onDisconnect={() => setLeaving(account)}
              />
            ))}
          </ul>
        )}
        {canAdd && <ConnectForm teamId={teamId} first={accounts.length === 0} />}
        <p className="text-[12px] text-tertiary">
          {t(
            'Each account starts with no Bot allowed. A Bot always shows you the final text and asks for your ok in the chat before publishing or scheduling.',
          )}
        </p>
      </section>
      <ConfirmDialog
        open={leaving !== null}
        title={t('Disconnect {name}?', { name: leaving?.name ?? 'Otto' })}
        description={t(
          'Your Bots stop using this account. The key still works in Otto: delete it there, under Settings → MCP, if you will not use it again.',
        )}
        confirmLabel={t('Disconnect')}
        destructive
        onConfirm={() => {
          if (leaving) disconnect.mutate({ id: leaving.id, name: leaving.name })
          setLeaving(null)
        }}
        onClose={() => setLeaving(null)}
      />
    </div>
  )
}
