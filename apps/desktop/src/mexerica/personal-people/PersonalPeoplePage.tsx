import { useMutation, useQuery } from '@tanstack/react-query'
import { Plus, Search, Users } from 'lucide-react'
import { useCallback, useMemo, useRef, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { EmptyState } from '../../components/EmptyState'
import { IconButton } from '../../components/ui/icon-button'
import { fieldClass, InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import {
  newOperation,
  peopleCall,
  peopleCapabilityQuery,
  peopleKeys,
  peopleSnapshotQuery,
} from './client'
import { civilToday, normalized } from './dates'
import { denied, emptyFields, failure, formatDay, transient, upcoming } from './labels'
import { PersonEditor } from './PersonEditor'

import type { PeopleCommand, PeopleOperation, PeopleScope, Person } from './contract'

type Props = { scope: PeopleScope }

export function PersonalPeoplePage({ scope }: Props) {
  return <ScopedPeople key={JSON.stringify(peopleKeys.all(scope))} scope={scope} />
}

function ScopedPeople({ scope }: Props) {
  const access = useQuery(peopleCapabilityQuery(scope), queryClient)
  const snapshot = useQuery(
    { ...peopleSnapshotQuery(scope), enabled: access.data != null },
    queryClient,
  )

  if (access.isPending || (access.data && snapshot.isPending))
    return (
      <p role="status" className="p-6 text-[13px] text-secondary">
        {t('Loading people…')}
      </p>
    )
  if (!access.data || denied(snapshot.error))
    return (
      <EmptyState
        icon={Users}
        title={t('People')}
        description={t('People is not available for this account in this team.')}
      />
    )
  if (!snapshot.data)
    return (
      <EmptyState
        icon={Users}
        title={t('People')}
        description={t('Could not load your people. Check your connection.')}
        primaryAction={{ label: t('Try again'), onClick: () => void snapshot.refetch() }}
      />
    )

  return (
    <PeopleContent
      scope={scope}
      people={snapshot.data.people}
      teamName={access.data.teamName}
      stale={snapshot.isError}
    />
  )
}

function PeopleContent({
  scope,
  people,
  teamName,
  stale,
}: Props & { people: Person[]; teamName?: string; stale: boolean }) {
  const today = civilToday()
  const [filter, setFilter] = useState('')
  const [newName, setNewName] = useState('')
  const [selected, setSelected] = useState<string>()
  const [leaving, setLeaving] = useState<string | null>()
  const dirty = useRef(false)
  const markDirty = useCallback((value: boolean) => {
    dirty.current = value
  }, [])
  const rows = useRef(new Map<string, HTMLButtonElement>())
  const [pending, setPending] = useState<PeopleOperation>()
  const apply = useMutation(
    {
      mutationFn: (operation: PeopleOperation) => peopleCall(scope, { kind: 'apply', operation }),
      onSettled: () => queryClient.invalidateQueries({ queryKey: peopleKeys.snapshot(scope) }),
    },
    queryClient,
  )
  const sorted = useMemo(
    () =>
      people.toSorted((a, b) => a.name.localeCompare(b.name, locale) || a.id.localeCompare(b.id)),
    [people],
  )
  const query = normalized(filter.trim())
  const shown = query
    ? sorted.filter((person) => normalized(`${person.name} ${person.relation}`).includes(query))
    : sorted
  const person = people.find(({ id }) => id === selected)

  async function send(operation: PeopleOperation) {
    setPending(undefined)
    try {
      await apply.mutateAsync(operation)

      return true
    } catch (error) {
      if (transient(error)) setPending(operation)
      toast.error(t('Not saved'), failure(error), {
        action: transient(error)
          ? { label: t('Try again'), onClick: () => void send(operation) }
          : undefined,
      })

      return false
    }
  }
  const submit = (command: PeopleCommand) => send(newOperation(command))

  function choose(id: string | undefined) {
    if (id === selected) return
    if (dirty.current) {
      setLeaving(id ?? null)

      return
    }
    setSelected(id)
  }

  async function add() {
    const name = newName.trim()

    if (!name) return
    const id = crypto.randomUUID()

    if (await submit({ kind: 'person.create', id, fields: emptyFields(name) })) {
      setNewName('')
      dirty.current = false
      setSelected(id)
    }
  }

  function moveFocus(event: React.KeyboardEvent, id: string) {
    const index = shown.findIndex((row) => row.id === id)
    const next =
      event.key === 'ArrowDown'
        ? shown[index + 1]
        : event.key === 'ArrowUp'
          ? shown[index - 1]
          : event.key === 'Home'
            ? shown[0]
            : event.key === 'End'
              ? shown.at(-1)
              : undefined

    if (!next) return
    event.preventDefault()
    rows.current.get(next.id)?.focus()
  }

  return (
    <div className="flex h-full min-h-0 text-main" data-personal-people="">
      <aside
        aria-label={t('People')}
        className={`flex w-[320px] shrink-0 flex-col gap-3 border-r border-main p-4 max-md:w-full max-md:border-r-0 ${person ? 'max-md:hidden' : ''}`}
      >
        <header>
          <h1 className="text-[18px] font-semibold">{t('People')}</h1>
          <p className="text-[12px] text-tertiary">
            {teamName ? t('Private · {team}', { team: teamName }) : t('Private in this team')}
            {stale ? ` · ${t('Showing the last saved copy')}` : ''}
          </p>
        </header>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void add()
          }}
        >
          <input
            className={`${fieldClass} h-8`}
            aria-label={t('Name of the new person')}
            placeholder={t('Add a person by name')}
            value={newName}
            maxLength={120}
            onChange={(event) => setNewName(event.target.value)}
          />
          <IconButton
            type="submit"
            size="lg"
            label={t('Add person')}
            icon={<Plus aria-hidden />}
            disabled={!newName.trim() || apply.isPending}
          />
        </form>
        <InputGroup className="flex h-8 items-center gap-2 rounded-md border border-main bg-surface px-2.5">
          <Search className="size-3.5 text-tertiary" aria-hidden />
          <InputGroupInput
            className="text-[12.5px]"
            aria-label={t('Filter people')}
            placeholder={t('Filter people')}
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
        </InputGroup>
        <ul className="-mx-1 min-h-0 flex-1 overflow-y-auto" aria-label={t('People')}>
          {shown.map((row) => {
            const next = upcoming(row, today)

            return (
              <li key={row.id}>
                <button
                  type="button"
                  ref={(element) => {
                    if (element) rows.current.set(row.id, element)
                    else rows.current.delete(row.id)
                  }}
                  aria-current={row.id === selected ? 'true' : undefined}
                  className="flex w-full flex-col items-start rounded-md px-2 py-1.5 text-left outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus aria-[current=true]:bg-state-selected"
                  onClick={() => choose(row.id)}
                  onKeyDown={(event) => moveFocus(event, row.id)}
                >
                  <span className="w-full truncate text-[13px] font-medium">{row.name}</span>
                  <span className="w-full truncate text-[11.5px] text-tertiary">
                    {[row.relation, next && t('Next: {date}', { date: formatDay(next) })]
                      .filter(Boolean)
                      .join(' · ') || t('No dates yet')}
                  </span>
                </button>
              </li>
            )
          })}
          {shown.length === 0 && (
            <li className="px-2 py-3 text-[12.5px] text-tertiary">
              {people.length === 0
                ? t('No people yet. Add the first one by name.')
                : t('No one matches this filter.')}
            </li>
          )}
        </ul>
      </aside>
      <section className={`min-w-0 flex-1 overflow-y-auto ${person ? '' : 'max-md:hidden'}`}>
        {person ? (
          <PersonEditor
            key={person.id}
            person={person}
            today={today}
            busy={apply.isPending || Boolean(pending)}
            onDirty={markDirty}
            onSave={(fields, baseRev) =>
              submit({ kind: 'person.edit', id: person.id, baseRev, fields })
            }
            onDelete={async () => {
              if (await submit({ kind: 'person.delete', id: person.id, baseRev: person.rev })) {
                dirty.current = false
                setSelected(undefined)
              }
            }}
            onBack={() => {
              choose(undefined)
              rows.current.get(person.id)?.focus()
            }}
          />
        ) : (
          <EmptyState
            icon={Users}
            title={t('Choose a person')}
            description={t('Pick someone on the list to see their dates and routines.')}
          />
        )}
      </section>
      <ConfirmDialog
        open={leaving !== undefined}
        title={t('Discard changes?')}
        description={t('The changes to this person have not been saved.')}
        confirmLabel={t('Discard')}
        destructive
        onConfirm={() => {
          dirty.current = false
          setSelected(leaving ?? undefined)
        }}
        onClose={() => setLeaving(undefined)}
      />
    </div>
  )
}
