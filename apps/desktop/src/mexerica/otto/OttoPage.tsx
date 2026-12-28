import clsx from 'clsx'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ConnectorAccountsPage } from '../connector-accounts/ConnectorAccountsPage'
import { useOwnBots } from '../connector-accounts/use-own-bots'
import { OfficialMcpLogo } from '../official-mcp/logos/OfficialMcpLogo'

import { networkName, networkStatus, ottoDescription, ottoFootnote } from './copy'
import { ConnectForm } from './OttoConnectForm'
import {
  useDisconnectOtto,
  useOttoBot,
  useOttoNewBots,
  useRefreshOtto,
  useRenameOtto,
} from './use-otto'

import type { OttoAccount, OttoState } from '../../../shared/mexerica/otto'
import type { AccountView } from '../connector-accounts/types'

function Networks({ account }: { account: OttoAccount }) {
  return (
    <div className="space-y-1.5">
      <h4 className="text-[12.5px] font-medium text-main">{t('Networks in this account')}</h4>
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
  )
}

/** Otto's page in Connectors: connect with a key, each account with its networks and Bots. */
export function OttoPage({ teamId, state }: { teamId: string; state: OttoState }) {
  const bots = useOwnBots(teamId)
  const rename = useRenameOtto(teamId)
  const update = useRefreshOtto(teamId)
  const toggle = useOttoBot(teamId)
  const newBots = useOttoNewBots(teamId)
  const footnote = ottoFootnote(state.botAccess)
  const disconnect = useDisconnectOtto(teamId)
  const [leaving, setLeaving] = useState<OttoAccount | null>(null)
  const canAdd = state.available && state.accounts.length < state.maxAccounts
  const accounts = state.accounts.map((account): AccountView => ({
    key: account.id,
    name: account.name,
    detail: [account.accountName, account.accountEmail].filter(Boolean).join(' · ') || null,
    status:
      account.status === 'reconnect'
        ? { text: t('The key stopped working. Disconnect and paste a new one.'), attention: true }
        : { text: t('Connected') },
    rename: {
      defaultName: 'Otto',
      maxLength: 64,
      onSave: (name) => rename.mutateAsync({ id: account.id, name }),
    },
    actions: (
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={update.isPending}
        aria-label={t('Update {name}', { name: account.name })}
        onClick={() => update.mutate(account.id)}
      >
        {t('Update')}
      </Button>
    ),
    disconnect: { onClick: () => setLeaving(account) },
    access: (bot) => {
      const allowed = account.botIds.includes(bot.sessionId)

      return {
        allowed,
        disabled: account.status !== 'active' && !allowed,
        onToggle: (on) => toggle.mutate({ id: account.id, botId: bot.sessionId, allowed: on }),
      }
    },
    ...(account.newBots !== undefined && {
      newBots: {
        on: account.newBots,
        disabled: account.status !== 'active' && !account.newBots,
        saving: newBots.isPending,
        onChange: (allowed) => newBots.mutate({ id: account.id, allowed }),
      },
    }),
    extra: <Networks account={account} />,
  }))

  return (
    <ConnectorAccountsPage
      logo={<OfficialMcpLogo id="otto" size={40} />}
      smallLogo={<OfficialMcpLogo id="otto" size={28} />}
      name="Otto"
      connector="otto"
      description={ottoDescription()}
      notice={
        !state.available && (
          <div className="plugin-notice" role="status">
            <p className="font-medium text-main">{t('Turned off on this server')}</p>
            <p>{t('An administrator turned off Otto on this server.')}</p>
          </div>
        )
      }
      accounts={accounts}
      bots={bots}
      empty={t('No account connected yet.')}
      footnote={footnote}
    >
      {canAdd && (
        <ConnectForm
          teamId={teamId}
          first={accounts.length === 0}
          {...(state.botAccess && { bots })}
        />
      )}
      {accounts.length === 0 && <p className="text-[12px] text-tertiary">{footnote}</p>}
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
    </ConnectorAccountsPage>
  )
}
