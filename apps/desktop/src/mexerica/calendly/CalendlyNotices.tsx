import { CALENDLY_NOTICE_KINDS } from '../../../shared/mexerica/calendly'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { useCalendlyNotices } from './use-calendly'

import type {
  CalendlyAccount,
  CalendlyNoticeKind,
  CalendlyNotices as Notices,
} from '../../../shared/mexerica/calendly'

const kindLabel = (kind: CalendlyNoticeKind) =>
  kind === 'booked'
    ? t('New bookings')
    : kind === 'canceled'
      ? t('Cancellations')
      : t('Rescheduled meetings')

function stateText(state: Notices['state']): string | null {
  switch (state) {
    case 'on':
      return t('Your phone and computer get a notice when this happens.')
    case 'pending':
      return t('Turning on notices…')
    case 'failed':
      return t('Calendly did not turn on notices for this key. Mexerica tries again on its own.')
    case 'unavailable':
      return t('This server cannot receive notices from Calendly.')
    case 'off':
      return null
  }
}

/** One switch per kind of booking notice of one account; all off ends them at Calendly. */
export function CalendlyNotices({
  teamId,
  account,
  notices,
}: {
  teamId: string
  account: CalendlyAccount
  notices: Notices
}) {
  const set = useCalendlyNotices(teamId)
  const needsKey = account.missingScopes.includes('webhooks:write')
  const usable = account.status === 'active' && notices.state !== 'unavailable' && !needsKey
  const note = needsKey
    ? t('Notices start once you paste a new key with every permission ticked.')
    : stateText(notices.state)

  return (
    <div className="space-y-1.5">
      <h4 className="text-[12.5px] font-medium text-main">{t('Booking notices')}</h4>
      {note && (
        <p
          className={
            notices.state === 'failed' && !needsKey
              ? 'text-[12px] text-warning'
              : 'text-[12px] text-tertiary'
          }
          role="status"
        >
          {note}
        </p>
      )}
      <ul className="divide-y divide-line-control/45">
        {CALENDLY_NOTICE_KINDS.map((kind) => (
          <li key={kind} className="flex items-center justify-between gap-3 py-1.5">
            <span className="text-[13px] text-main">{kindLabel(kind)}</span>
            <Switch
              checked={notices.switches[kind]}
              disabled={!usable || set.isPending}
              label={t('Notices for {kind} on {name}', {
                kind: kindLabel(kind),
                name: account.name,
              })}
              onChange={(next) =>
                set.mutate({ id: account.id, switches: { ...notices.switches, [kind]: next } })
              }
            />
          </li>
        ))}
      </ul>
    </div>
  )
}
