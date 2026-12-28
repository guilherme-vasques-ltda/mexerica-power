import { locale, t } from '../../i18n'

import type { Publications } from '../../../shared/mexerica/pages'

export function MonthUsage({ used, limit, renewsAt }: Publications) {
  const percent = Math.min(100, Math.round((used / limit) * 100))
  const usage = t('{used} of {limit} new pages this month', {
    used: String(used),
    limit: String(limit),
  })
  const renews = new Date(renewsAt).toLocaleDateString(locale, {
    day: 'numeric',
    month: 'long',
    timeZone: 'America/Sao_Paulo',
  })

  return (
    <div className="space-y-1.5">
      <p className="m-0 flex flex-wrap justify-between gap-x-4 text-[13px] text-main">
        <span>{usage}</span>
        <span className="text-secondary">{t('Renews {date}', { date: renews })}</span>
      </p>
      <div
        role="meter"
        aria-label={usage}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={used}
        className="h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken"
      >
        <div
          className={`h-full rounded-full ${used >= limit ? 'bg-warning' : 'bg-action-primary'}`}
          style={{ width: `${String(percent)}%` }}
        />
      </div>
      <p className="m-0 text-[12px] text-secondary">
        {t(
          'Updating a page keeps its address and does not count. Deleting does not give one back.',
        )}
      </p>
    </div>
  )
}
