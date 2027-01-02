import clsx from 'clsx'

import { t } from '../../i18n'

import { sourceName, sourceStateLabel } from './brief-model'
import { BRIEF_SOURCES } from './contract'
import { KeepDaily } from './KeepDaily'

import type { BriefWrite } from './brief-model'
import type { Brief } from './contract'

/** The sources, the quiet hours and a summary that comes less than daily. */
export function BriefStatus({ data, write }: { data: Brief; write: BriefWrite }) {
  return (
    <>
      <ul aria-label={t('Sources')} className="flex flex-wrap gap-1">
        {BRIEF_SOURCES.map((source) => (
          <li
            key={source}
            className={clsx(
              'rounded px-1.5 py-0.5 text-[11px]',
              data.sources[source] === 'watching'
                ? 'bg-status-success/10 text-primary'
                : 'bg-surface-sunken text-secondary',
            )}
          >
            {sourceName(source)} · {sourceStateLabel(data.sources[source])}
          </li>
        ))}
      </ul>
      {data.quiet && (
        <p className="text-[12px] text-secondary">{t('Quiet hours now: notices wait.')}</p>
      )}
      {data.cadence.everyDays > 1 && (
        <div className="flex flex-wrap items-center gap-x-2 text-[12px] text-secondary">
          <p>
            {t('Daily summary every {n} days while the last ones go unread.', {
              n: data.cadence.everyDays,
            })}
          </p>
          {data.preferences.keepDaily === false && !data.items.some((item) => item.keepDaily) && (
            <KeepDaily
              pending={write.pending}
              onKeep={() => write.mutate({ kind: 'prefs', prefs: { keepDaily: true } })}
            />
          )}
        </div>
      )}
    </>
  )
}
