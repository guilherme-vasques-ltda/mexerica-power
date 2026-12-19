import { CalendarHeart, Pencil, Plus, Repeat, Sparkles, StickyNote, Users } from 'lucide-react'

import { EmptyState } from '../../components/EmptyState'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { categoryLabel } from '../personal-areas/categories'

import { nextDate, nextRoutine, validDate } from './dates'
import { formatDay } from './labels'

import type { Person } from './contract'

/** What the list shows beside it for the chosen person; changes go through the edit dialog. */
export function PersonDetail({
  person,
  today,
  initials,
  onEdit,
  onEnrich,
  enriching,
}: {
  person: Person
  today: string
  initials: string
  onEdit: () => void
  onEnrich?: () => void
  enriching?: boolean
}) {
  const group = categoryLabel('people', person.relation)

  return (
    <article
      className="personal-area-detail"
      aria-label={t('Details of {name}', { name: person.name })}
    >
      <header className="flex items-center gap-3">
        <i
          className="personal-area-avatar"
          style={{ inlineSize: '3rem', blockSize: '3rem', fontSize: '1rem' }}
          aria-hidden
        >
          {initials}
        </i>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[22px] font-bold tracking-tight">{person.name}</h2>
          {group && <p className="text-[12.5px] text-secondary">{group}</p>}
          {person.contact && (
            <p className="truncate text-[12.5px] text-secondary">{person.contact}</p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {onEnrich && (
            <Button variant="secondary" size="sm" disabled={enriching} onClick={onEnrich}>
              <Sparkles className="size-3.5" aria-hidden />
              {t('Complete details')}
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={onEdit}>
            <Pencil className="size-3.5" aria-hidden />
            {t('Edit')}
          </Button>
        </div>
      </header>
      {person.notes && (
        <section>
          <h3>
            <StickyNote className="size-4" aria-hidden />
            {t('Notes')}
          </h3>
          <p className="whitespace-pre-line text-[13px] leading-relaxed [overflow-wrap:anywhere]">
            {person.notes}
          </p>
        </section>
      )}
      <section>
        <h3>
          <CalendarHeart className="size-4" aria-hidden />
          {t('Dates')}
        </h3>
        {person.dates.length === 0 ? (
          <p className="text-[12.5px] text-tertiary">{t('No dates yet')}</p>
        ) : (
          <dl>
            {person.dates.map((date) => {
              const next = validDate(date) ? nextDate(date, today) : null

              return (
                <div key={date.id}>
                  <dt>{date.label}</dt>
                  <dd>
                    {next
                      ? next.turns === null
                        ? t('Next: {date}', { date: formatDay(next.date) })
                        : t('Next: {date} · {years} years', {
                            date: formatDay(next.date),
                            years: next.turns,
                          })
                      : t('This date does not exist.')}
                  </dd>
                </div>
              )
            })}
          </dl>
        )}
      </section>
      <section>
        <h3>
          <Repeat className="size-4" aria-hidden />
          {t('Routines')}
        </h3>
        {person.routines.length === 0 ? (
          <p className="text-[12.5px] text-tertiary">{t('No routines yet')}</p>
        ) : (
          <dl>
            {person.routines.map((routine) => {
              const next = nextRoutine(routine, today)

              return (
                <div key={routine.id}>
                  <dt>{routine.label}</dt>
                  <dd>
                    {routine.paused
                      ? t('Paused · no next date')
                      : next?.overdue
                        ? t('Overdue since {date}', { date: formatDay(next.date) })
                        : next
                          ? t('Next: {date}', { date: formatDay(next.date) })
                          : ''}
                  </dd>
                </div>
              )
            })}
          </dl>
        )}
      </section>
    </article>
  )
}

/** Beside the list when nobody is chosen: a welcome while the list is empty, a hint otherwise. */
export function PeopleEmpty({
  none,
  offline,
  onAdd,
}: {
  none: boolean
  offline: boolean
  onAdd: () => void
}) {
  return (
    <EmptyState
      icon={Users}
      title={none ? t('No people yet') : t('Choose a person')}
      description={
        none
          ? t(
              'Keep the people who matter to you, with their important dates and routines. Only you can see them.',
            )
          : t('Pick someone on the list to see their dates and routines.')
      }
      primaryAction={
        none
          ? {
              label: t('New person'),
              icon: Plus,
              disabled: offline,
              onClick: onAdd,
            }
          : undefined
      }
    />
  )
}
