import { t } from '../../i18n'

import { BaseTile } from './BaseTile'
import { CloudStatusRetry } from './CloudStatusRetry'
import { hoursAndMinutes } from './hours'

import type { useCloudBaseChoice } from './useCloudBaseChoice'

export function CloudBaseChoice({
  offered,
  chosen,
  choose,
  availability,
  retry,
}: ReturnType<typeof useCloudBaseChoice>) {
  if (retry) return <CloudStatusRetry onRetry={retry} />
  if (!offered || !availability) return null

  return (
    <>
      <button
        type="button"
        aria-pressed={chosen}
        onClick={choose}
        className={`flex w-full items-start gap-3 rounded-lg border px-3.5 py-3 text-start transition-colors hover:bg-state-hover ${chosen ? 'border-line-brand' : 'border-line-control'}`}
      >
        <BaseTile />
        <span className="min-w-0">
          <span className="block text-[13px] font-medium text-main">
            {t('Base computer in Mexerica Cloud')}
          </span>
          <span className="mt-0.5 block text-[12px] text-tertiary">
            {t('One of your own, which keeps its files from one Task to the next')}
          </span>
        </span>
      </button>
      {chosen && (
        <div className="space-y-2 px-1 pt-1 text-[12.5px] text-secondary">
          <ul className="list-disc space-y-1 ps-5">
            <li>{t('Sleeps when the Task stops and wakes for a new message')}</li>
            <li>{t('Only you use it. Nobody on the team can enter it')}</li>
            <li>
              {t(
                'Its time on comes out of your plan’s hours, and it turns on now and then to keep its files',
              )}
            </li>
          </ul>
          <p role="status">
            {availability.available || availability.reason === 'busy'
              ? t('{hours} left this month', { hours: hoursAndMinutes(availability.hoursLeft) })
              : t('This team has used its Mexerica Cloud hours for this month.')}
          </p>
          {!availability.available && availability.reason === 'busy' && (
            <p>{t('Mexerica Cloud is busy. Try again later.')}</p>
          )}
        </div>
      )}
    </>
  )
}
