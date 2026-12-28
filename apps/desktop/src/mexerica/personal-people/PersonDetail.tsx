import {
  CalendarHeart,
  MailSearch,
  Pencil,
  Plus,
  Repeat,
  SearchCheck,
  StickyNote,
  Users,
} from 'lucide-react'

import { EmptyState } from '../../components/EmptyState'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { categoryLabel } from '../personal-areas/categories'

import type { Category } from '../personal-areas/categories'

import { nextDate, nextRoutine, validDate } from './dates'
import { formatDay } from './labels'
import { PersonHistory } from './PersonHistory'

import type { Person, PersonFields } from './contract'

const NONE = '-'

/** The chosen person's page: who they are, their history, notes, dates and routines; edits happen here. */
export function PersonDetail({
  person,
  today,
  initials,
  teamId,
  categories,
  writable,
  history,
  busy,
  onEdit,
  onEnrich,
  enriching,
  onChange,
}: {
  person: Person
  today: string
  initials: string
  teamId: string
  categories: readonly Category[]
  /** The person can save now: online and the area is open. */
  writable: boolean
  /** The server keeps a history and the person can write now. */
  history: boolean
  busy: boolean
  onEdit: () => void
  onEnrich?: () => void
  enriching?: boolean
  /** Saves these fields over the person's current ones. */
  onChange: (patch: Partial<PersonFields>) => Promise<boolean>
}) {
  const group = categoryLabel('people', person.relation)
  const options = [
    { value: NONE, label: t('None|category') },
    ...categories.map(({ value, label }) => ({ value, label })),
    ...(person.relation && !categories.some(({ value }) => value === person.relation)
      ? [{ value: person.relation, label: group || person.relation }]
      : []),
  ]

  return (
    <article
      className="personal-area-detail"
      aria-label={t('Details of {name}', { name: person.name })}
    >
      <header className="flex flex-wrap items-center gap-3">
        <i
          className="personal-area-avatar"
          style={{ inlineSize: '3rem', blockSize: '3rem', fontSize: '1rem' }}
          aria-hidden
        >
          {initials}
        </i>
        <div className="min-w-0 flex-1 basis-48">
          <h2 className="[overflow-wrap:anywhere] text-[22px] font-bold tracking-tight">
            {person.name}
          </h2>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-secondary">
            <AppSelect
              size="sm"
              ariaLabel={t('Category')}
              triggerClassName="w-auto"
              value={person.relation || NONE}
              options={options}
              disabled={!writable || busy}
              onValueChange={(value) => {
                const relation = value === NONE ? '' : value

                if (relation !== person.relation) void onChange({ relation })
              }}
            />
            {person.contact && <span className="[overflow-wrap:anywhere]">{person.contact}</span>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onEnrich && (
            <Button variant="secondary" size="sm" disabled={enriching} onClick={onEnrich}>
              <SearchCheck className="size-3.5" aria-hidden />
              {t('Complete details')}
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={onEdit}>
            <Pencil className="size-3.5" aria-hidden />
            {t('Edit here')}
          </Button>
        </div>
      </header>
      {(history || Boolean(person.log?.length)) && (
        <PersonHistory
          person={person}
          teamId={teamId}
          writable={history}
          busy={busy}
          onChange={(log) => onChange({ log })}
        />
      )}
      {person.notes && (
        <section>
          <h3>
            <StickyNote className="size-4" aria-hidden />
            {t('Notes')}
          </h3>
          <p className="whitespace-pre-line text-[15px] leading-relaxed [overflow-wrap:anywhere]">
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
  onMail,
}: {
  none: boolean
  offline: boolean
  onAdd: () => void
  onMail?: () => void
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
          ? onMail
            ? {
                label: t('Find people in email'),
                icon: MailSearch,
                disabled: offline,
                onClick: onMail,
              }
            : {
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
