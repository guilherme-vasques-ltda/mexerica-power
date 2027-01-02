import { useId, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { useDisconnectCalendarAgent, useStartCalendarAgent } from './use-agendas'

import type {
  GoogleCalendarAccount,
  GoogleCalendarAgentAction,
  GoogleCalendarAgentStatus,
} from '../../../shared/mexerica/google-calendar'

function statusText(status?: GoogleCalendarAgentStatus) {
  if (status === 'closing') return t('Removing…')
  if (status === 'active') return t('Connected')
  if (status === 'pending')
    return t('Waiting for {name}… complete the authorization in your browser.', { name: 'Google' })

  return t('Not connected')
}

export function CalendarAgentAccess({
  teamId,
  account,
  action,
}: {
  teamId: string
  account: GoogleCalendarAccount
  action: GoogleCalendarAgentAction
}) {
  const start = useStartCalendarAgent(teamId)
  const revoke = useDisconnectCalendarAgent(teamId)
  const [confirm, setConfirm] = useState(false)
  const statusId = useId()
  const helpId = useId()
  const active = action === 'revoke'
  const pending = action === 'cancel'
  const closing = revoke.isPending || action === 'closing'
  const canStart = action === 'authorize' && !closing
  const name = account.label ?? account.email
  const status = closing ? 'closing' : account.agentStatus
  const apply = () => {
    if (pending) revoke.mutate({ id: account.id, pending: true })
    else if (active) setConfirm(true)
    else if (canStart) start.mutate(account.id)
  }
  let label = t('Authorize')

  if (active) label = t('Revoke access')
  if (pending) label = t('Cancel')

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <div className="space-y-1">
        <h4 className="text-[12.5px] font-medium text-main">{t('Calendar access for Bots')}</h4>
        <p id={statusId} role="status" className="text-[12px] text-tertiary">
          {start.isPending ? t('Pending') : statusText(status)}
        </p>
        {canStart && (
          <p id={helpId} className="text-[12px] text-tertiary">
            {t('Read only')} · {t('Your own calendar access stays the same.')}
          </p>
        )}
      </div>
      {!closing && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={start.isPending}
          aria-describedby={canStart ? `${statusId} ${helpId}` : statusId}
          onClick={apply}
        >
          {label}
          <span className="sr-only"> {name}</span>
        </Button>
      )}
      <ConfirmDialog
        open={confirm}
        title={t('Calendar access for Bots')}
        description={`${name} · ${t('Your own calendar access stays the same.')}`}
        confirmLabel={t('Revoke access')}
        destructive
        onClose={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false)
          revoke.mutate({ id: account.id, pending: false })
        }}
      />
    </div>
  )
}
