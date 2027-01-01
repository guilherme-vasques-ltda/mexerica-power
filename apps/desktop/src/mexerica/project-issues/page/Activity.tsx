// One timeline of what happened to the issue.
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { timeline } from './timeline'
import { ActivityEntry } from './ActivityEntry'

import type { Person } from '../../../../shared/mexerica/project-issues/model'
import type { Activity as Data, Filter } from './timeline'

export function Activity({
  data,
  people,
  older,
  loadingOlder,
  onOlder,
  onOpenTask,
}: {
  data: Data
  people: Person[]
  older: boolean
  loadingOlder: boolean
  onOlder: () => void
  onOpenTask?: (sessionId: string) => void
}) {
  const [filter, setFilter] = useState<Filter>('all')
  const entries = timeline(data, filter)
  const filters: [Filter, string][] = [
    ['all', t('All|activity')],
    ['comments', t('Comments')],
    ['agent', t('Agent')],
  ]

  return (
    <section aria-label={t('Activity')}>
      <div className="mb-3 mt-8 flex items-center justify-between gap-2.5">
        <h2 className="text-[14px] font-semibold text-main">{t('Activity')}</h2>
        <div role="group" aria-label={t('Show')} className="flex gap-1">
          {filters.map(([key, name]) => (
            <Button
              key={key}
              variant={filter === key ? 'secondary' : 'ghost'}
              size="xs"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
            >
              {name}
            </Button>
          ))}
        </div>
      </div>
      {older && (
        <div className="mb-3 flex justify-center">
          <Button variant="secondary" size="xs" disabled={loadingOlder} onClick={onOlder}>
            {loadingOlder ? t('Loading…') : t('Show older')}
          </Button>
        </div>
      )}
      <div className="grid gap-3.5">
        {entries.map((entry) => (
          <ActivityEntry
            key={entry.id}
            issueId={data.issue.id}
            entry={entry}
            people={people}
            onOpenTask={onOpenTask}
          />
        ))}
        {!entries.length && <p className="text-[13px] text-tertiary">{t('Nothing here yet.')}</p>}
      </div>
    </section>
  )
}
