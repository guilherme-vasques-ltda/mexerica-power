import { ChevronLeft } from 'lucide-react'
import { useState } from 'react'

import { CALENDLY_NAME_MAX } from '../../../shared/mexerica/calendly'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { InlineRename } from '../../components/ui/inline-rename'
import { t } from '../../i18n'
import { ConnectionLogo } from '../composio/ConnectionLogo'

import { CalendlyBots } from './CalendlyBots'
import { CalendlyConnect } from './CalendlyConnect'
import { CalendlyNotices } from './CalendlyNotices'
import { calendlyScopeText } from './copy'
import { useDisconnectCalendly, useOwnBots, useRenameCalendly } from './use-calendly'

import type { CalendlyAccount, CalendlyState } from '../../../shared/mexerica/calendly'
import type { Bot } from './use-calendly'

function AccountCard({
  teamId,
  account,
  bots,
  onNewKey,
  onDisconnect,
}: {
  teamId: string
  account: CalendlyAccount
  bots: Bot[]
  onNewKey: () => void
  onDisconnect: () => void
}) {
  const rename = useRenameCalendly(teamId)
  const [editing, setEditing] = useState(false)
  const reconnect = account.status === 'reconnect'

  return (
    <li className="space-y-3 rounded-xl border border-line-control/60 bg-surface-sheet px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <ConnectionLogo teamId={teamId} toolkit="calendly" name="Calendly" size={28} />
        <span className="min-w-[10rem] flex-1">
          <span className="flex min-w-0">
            <InlineRename
              value={account.name}
              defaultName="Calendly"
              canEdit
              editing={editing}
              onEditingChange={setEditing}
              maxLength={CALENDLY_NAME_MAX}
              errorTitle={t('Could not rename connection')}
              ariaLabel={t('Connection name')}
              className="text-[14px] font-medium text-main"
              onSave={(name) => rename.mutateAsync({ id: account.id, name })}
            />
          </span>
          <span className="block truncate text-[12px] text-secondary">
            {[account.calendlyName, account.email].filter(Boolean).join(' · ')}
          </span>
          <span
            className={
              reconnect ? 'block text-[12px] text-warning' : 'block text-[12px] text-tertiary'
            }
          >
            {reconnect
              ? t('Paste a new key')
              : t('Connected · key ending in {tail}', { tail: account.tokenTail })}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          {reconnect && (
            <Button type="button" size="sm" onClick={onNewKey}>
              {t('Paste a new key')}
            </Button>
          )}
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
      {account.missingScopes.length > 0 && (
        <div className="plugin-notice" role="status">
          <p className="font-medium text-main">{t('This key is missing permissions')}</p>
          <p>
            {t('Missing: {list}. Create a new key with them in Calendly and paste it here.', {
              list: account.missingScopes.map(calendlyScopeText).join(', '),
            })}
          </p>
        </div>
      )}
      {account.orgAdmin === true && (
        <p className="text-[12px] text-secondary">
          {t(
            'This key can see the calendar of your whole Calendly organization. Mexerica uses only yours.',
          )}
        </p>
      )}
      {account.notices && (
        <CalendlyNotices teamId={teamId} account={account} notices={account.notices} />
      )}
      <CalendlyBots teamId={teamId} account={account} bots={bots} />
    </li>
  )
}

/**
 * The Calendly page in Connectors: what it is, each account of the person with its name, the Bots
 * allowed on it and its own disconnect, and connecting another account with a pasted key.
 */
export function CalendlyPage({
  teamId,
  state,
  onBack,
}: {
  teamId: string
  state: CalendlyState
  onBack?: () => void
}) {
  const bots = useOwnBots(teamId)
  const disconnect = useDisconnectCalendly(teamId)
  const [leaving, setLeaving] = useState<CalendlyAccount | null>(null)
  const [adding, setAdding] = useState(false)
  const accounts = state.accounts
  const showConnect = state.available && (accounts.length === 0 || adding)

  return (
    <div className="space-y-5">
      {onBack && (
        <button
          type="button"
          className="flex items-center gap-1 text-[12.5px] text-secondary outline-none hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus"
          onClick={onBack}
        >
          <ChevronLeft aria-hidden size={14} />
          {t('Calendars')}
          <span className="text-tertiary">›</span>
          <span className="text-main">Calendly</span>
        </button>
      )}
      <div className="flex items-start gap-3">
        <ConnectionLogo teamId={teamId} toolkit="calendly" name="Calendly" size={40} />
        <div className="min-w-0 space-y-1">
          <h2 className="text-[18px] font-semibold text-main">Calendly</h2>
          <p className="text-[13.5px] text-secondary">
            {t('See your Calendly meetings and let your Bots share links and book for you.')}
          </p>
        </div>
      </div>
      {!state.available && (
        <div className="plugin-notice" role="status">
          <p className="font-medium text-main">{t('Not turned on yet')}</p>
          <p>{t('An administrator needs to turn on Calendly on this server.')}</p>
        </div>
      )}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-control/55 pb-2.5">
          <h3 className="text-[13px] font-medium text-main">{t('Connected accounts')}</h3>
          {state.available && accounts.length > 0 && !adding && accounts.length < 10 && (
            <Button type="button" size="sm" variant="secondary" onClick={() => setAdding(true)}>
              {t('Connect another account')}
            </Button>
          )}
        </div>
        {accounts.length === 0 && !showConnect && (
          <p className="text-[12.5px] text-tertiary">{t('No account connected yet.')}</p>
        )}
        {accounts.length > 0 && (
          <ul className="space-y-3">
            {accounts.map((account) => (
              <AccountCard
                key={account.id}
                teamId={teamId}
                account={account}
                bots={bots}
                onNewKey={() => setAdding(true)}
                onDisconnect={() => setLeaving(account)}
              />
            ))}
          </ul>
        )}
        {showConnect && (
          <CalendlyConnect teamId={teamId} scopes={state.scopes} onDone={() => setAdding(false)} />
        )}
        {accounts.length > 0 && (
          <p className="text-[12px] text-tertiary">
            {t(
              'Each account starts with no Bot allowed. A Bot you allow uses it in your conversations and automations, only with what you ticked.',
            )}
          </p>
        )}
      </section>
      <section className="space-y-1.5 border-t border-line-control/55 pt-3">
        <h3 className="text-[13px] font-medium text-main">{t('Other ways to connect')}</h3>
        <p className="text-[12.5px] text-secondary">
          {t(
            'Calendly is also in Mexerica Plugins and can be added as an MCP server. Only this connection shows your meetings in the app and lets you choose what each Bot may do.',
          )}
        </p>
      </section>
      <ConfirmDialog
        open={leaving !== null}
        title={t('Disconnect {name}?', { name: leaving?.name ?? 'Calendly' })}
        description={t(
          'Bots lose access to this account right away and Mexerica deletes the key. The key still exists in Calendly: delete it there too if you no longer use it.',
        )}
        confirmLabel={t('Disconnect')}
        destructive
        onClose={() => setLeaving(null)}
        onConfirm={() => {
          const target = leaving

          setLeaving(null)
          if (target) {
            disconnect.mutate(target)
          }
        }}
      />
    </div>
  )
}
