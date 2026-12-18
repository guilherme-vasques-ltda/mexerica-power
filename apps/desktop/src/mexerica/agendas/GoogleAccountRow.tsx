import { useState } from 'react'

import { LABEL_MAX } from '../../../shared/mexerica/google-calendar'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { CalendarSwitches } from './CalendarSwitches'
import { NameDialog } from './NameDialog'
import { useDisconnectGoogleCalendar, useUpdateGoogleCalendarAccount } from './use-agendas'

import type { GoogleCalendarAccount } from '../../../shared/mexerica/google-calendar'

/** One connected Google account: its label, reconnecting, disconnecting and its calendars. */
export function GoogleAccountRow({
  teamId,
  account,
  canConnect,
  onReconnect,
}: {
  teamId: string
  account: GoogleCalendarAccount
  canConnect: boolean
  onReconnect: () => void
}) {
  const [naming, setNaming] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const update = useUpdateGoogleCalendarAccount(teamId)
  const disconnect = useDisconnectGoogleCalendar(teamId)
  const reconnect = account.status === 'reconnect'

  return (
    <li className="space-y-2 rounded-xl border border-line-subtle px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-main">{account.email}</p>
          <p className="text-[12px] text-tertiary">
            {account.label ?? t('No label')}
            {reconnect && <span className="ml-2 text-status-warning">{t('Reconnect needed')}</span>}
          </p>
        </div>
        {reconnect && canConnect && (
          <Button type="button" size="sm" onClick={onReconnect}>
            {t('Reconnect')}
          </Button>
        )}
        <Button type="button" size="sm" variant="secondary" onClick={() => setNaming(true)}>
          {t('Edit label')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={disconnect.isPending}
          onClick={() => setLeaving(true)}
        >
          {t('Disconnect')}
        </Button>
      </div>
      <CalendarSwitches teamId={teamId} account={account} />
      {naming && (
        <NameDialog
          title={t('Account label')}
          description={account.email}
          label={t('Label')}
          initial={account.label ?? ''}
          maxLength={LABEL_MAX}
          suggestions={[t('Personal'), t('Work')]}
          optional
          busy={update.isPending}
          onClose={() => setNaming(false)}
          onSave={(label) =>
            update.mutate(
              { id: account.id, change: { label: label === '' ? null : label } },
              { onSuccess: () => setNaming(false) },
            )
          }
        />
      )}
      <AppAlertDialog
        open={leaving}
        destructive
        title={t('Disconnect {email}?', { email: account.email })}
        description={t('Your Bots stop seeing these calendars. Nothing is deleted from Google.')}
        confirmLabel={t('Disconnect')}
        onConfirm={() => disconnect.mutate(account)}
        onClose={() => setLeaving(false)}
      />
    </li>
  )
}
