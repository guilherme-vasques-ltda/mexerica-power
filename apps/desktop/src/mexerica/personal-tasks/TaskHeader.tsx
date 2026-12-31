import { Plus } from 'lucide-react'

import { locale, t } from '../../i18n'

export function TaskHeader({
  show,
  title,
  now,
  zone,
  progress,
  blocked,
  onNew,
}: {
  show: string
  title: string
  now: Date
  zone: string
  progress: { done: number; total: number }
  blocked: boolean
  onNew: () => void
}) {
  return (
    <header className="personal-task-header">
      <div>
        <h1>{title}</h1>
        {show === 'today' && (
          <p>
            {new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone: zone }).format(now)}
          </p>
        )}
        {show === 'upcoming' && <p>{t('Next 7 days')}</p>}
      </div>
      {show === 'today' && progress.total > 0 && (
        <div className="personal-task-progress">
          <svg width="36" height="36" viewBox="0 0 36 36" fill="none" strokeWidth="4" aria-hidden>
            <circle cx="18" cy="18" r="16" stroke="var(--pt-fill)" />
            <circle
              cx="18"
              cy="18"
              r="16"
              stroke="var(--pt-action)"
              pathLength="100"
              strokeDasharray={`${(100 * progress.done) / progress.total} 100`}
              transform="rotate(-90 18 18)"
            />
          </svg>
          <progress
            className="sr-only"
            max={progress.total}
            value={progress.done}
            aria-label={t('Progress of what is due today')}
          />
          <span>
            {t('Due today: {done} of {total} done', {
              done: String(progress.done),
              total: String(progress.total),
            })}
          </span>
        </div>
      )}
      <button className="personal-task-primary" type="button" disabled={blocked} onClick={onNew}>
        <Plus size={18} aria-hidden />
        {t('New task|personalTasks')}
      </button>
    </header>
  )
}
