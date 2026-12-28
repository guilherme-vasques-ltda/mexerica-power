import { useMutation } from '@tanstack/react-query'
import { Plus, Search } from 'lucide-react'
import { useCallback, useMemo, useRef, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { categoriesFor, categoryLabel, inCategory } from '../personal-areas/categories'
import { CategoryBar } from '../personal-areas/CategoryBar'

import { newOperation, peopleCall, peopleKeys } from './client'
import { usePeopleEnrich } from './usePeopleEnrich'
import { civilToday, normalized } from './dates'
import { discardDraft, draftKey } from './drafts'
import { blocked, failure, fieldsOf, initials, rowSummary, transient } from './labels'
import { NewPersonModal } from './NewPersonModal'
import { usePeopleFromMail } from './usePeopleFromMail'
import { PeopleEmpty, PersonDetail } from './PersonDetail'
import { PersonEditor } from './PersonEditor'

import type { PeopleCommand, PeopleOperation, PeopleScope, Person } from './contract'
import '../personal-areas/personal-areas.css'

export function PeopleContent({
  scope,
  people,
  teamName,
  offline,
  extras,
  history = false,
}: {
  scope: PeopleScope
  people: Person[]
  teamName?: string
  offline: boolean
  extras: boolean
  history?: boolean
}) {
  const today = civilToday()
  const [filter, setFilter] = useState('')
  const [category, setCategory] = useState('')
  const [adding, setAdding] = useState(false)
  const { findButton, findPeople, findDialog } = usePeopleFromMail(scope, people, offline, extras)
  const [editing, setEditing] = useState(false)
  const [selected, setSelected] = useState<string>()
  const [leaving, setLeaving] = useState(false)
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
  const categories = useMemo(
    () =>
      categoriesFor(
        'people',
        people.map(({ relation }) => relation),
      ),
    [people],
  )
  const shown = sorted.filter(
    (row) =>
      inCategory('people', row.relation, category) &&
      (!query ||
        normalized(
          `${row.name} ${categoryLabel('people', row.relation)} ${row.contact ?? ''}`,
        ).includes(query)),
  )
  const person = people.find(({ id }) => id === selected)

  async function send(operation: PeopleOperation) {
    setPending(undefined)
    try {
      await apply.mutateAsync(operation)

      return true
    } catch (error) {
      const retry = transient(error) || blocked(error)

      if (retry) setPending(operation)
      toast.error(t('Not saved'), failure(error), {
        action: retry ? { label: t('Try again'), onClick: () => void send(operation) } : undefined,
      })

      return false
    }
  }
  const submit = (command: PeopleCommand) => send(newOperation(command))
  const { enriching, enrichPerson, enrichDialog } = usePeopleEnrich(scope, offline, submit)

  function choose(id: string | undefined) {
    if (id === selected) return
    setEditing(false)
    setSelected(id)
  }

  function stopEditing() {
    if (dirty.current) {
      setLeaving(true)

      return
    }
    setEditing(false)
  }

  function moveFocus(event: React.KeyboardEvent, id: string) {
    const index = shown.findIndex((row) => row.id === id)
    const to = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: shown.length - 1 }
    const next = shown[to[event.key as keyof typeof to] ?? -1]

    if (!next) return
    event.preventDefault()
    rows.current.get(next.id)?.focus()
  }

  return (
    <div className="personal-area" data-personal-people="">
      <aside
        aria-label={t('People')}
        className={`personal-area-list ${person ? 'max-md:hidden' : ''}`}
      >
        <header className="flex items-start gap-2">
          <div className="personal-area-title min-w-0 flex-1">
            <h1>{t('People')}</h1>
            <p>
              {teamName ? t('Private · {team}', { team: teamName }) : t('Private in this team')}
            </p>
            {offline && (
              <p role="status">
                {t('No connection. Your changes stay here and saving waits until it is back.')}
              </p>
            )}
          </div>
          {findButton}
          <Button size="sm" disabled={offline} onClick={() => setAdding(true)}>
            <Plus className="size-4" aria-hidden />
            {t('New person')}
          </Button>
        </header>
        <InputGroup className="flex h-9 items-center gap-2 rounded-lg border border-main bg-surface px-2.5">
          <Search className="size-3.5 text-tertiary" aria-hidden />
          <InputGroupInput
            className="text-[12.5px] placeholder:text-tertiary"
            aria-label={t('Filter people')}
            placeholder={t('Filter people')}
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
        </InputGroup>
        <CategoryBar
          label={t('Categories')}
          categories={categories}
          value={category}
          total={people.length}
          onChange={setCategory}
        />
        <ul className="personal-area-rows" aria-label={t('People')}>
          {shown.map((row) => {
            return (
              <li key={row.id}>
                <button
                  type="button"
                  ref={(element) => {
                    if (element) rows.current.set(row.id, element)
                    else rows.current.delete(row.id)
                  }}
                  className="border-s-[3px] border-transparent aria-[current=true]:border-action-primary"
                  aria-current={row.id === selected ? 'true' : undefined}
                  onClick={() => choose(row.id)}
                  onKeyDown={(event) => moveFocus(event, row.id)}
                >
                  <i className="personal-area-avatar" aria-hidden>
                    {initials(row.name)}
                  </i>
                  <span className="personal-area-row-text">
                    <span className="!text-[15px]">{row.name}</span>
                    <span className="!text-[13px]">{rowSummary(row, today)}</span>
                  </span>
                </button>
              </li>
            )
          })}
          {shown.length === 0 && (
            <li className="personal-area-empty">
              {people.length === 0 ? t('No people yet') : t('No one matches this filter.')}
            </li>
          )}
        </ul>
      </aside>
      <section className={`personal-area-sheet ${person ? '' : 'max-md:hidden'}`}>
        {person && editing ? (
          <div className="personal-area-detail">
            <PersonEditor
              key={person.id}
              person={person}
              categories={categories}
              today={today}
              scope={scope}
              busy={apply.isPending || Boolean(pending)}
              offline={offline}
              extras={extras}
              onDirty={markDirty}
              onSave={(fields, baseRev) =>
                submit({ kind: 'person.edit', id: person.id, baseRev, fields })
              }
              onSaved={() => {
                dirty.current = false
                setEditing(false)
              }}
              onDelete={async () => {
                if (await submit({ kind: 'person.delete', id: person.id, baseRev: person.rev })) {
                  discardDraft(draftKey(scope, person.id))
                  dirty.current = false
                  setEditing(false)
                  setSelected(undefined)
                }
              }}
              onBack={stopEditing}
            />
          </div>
        ) : person ? (
          <PersonDetail
            key={person.id}
            person={person}
            today={today}
            initials={initials(person.name)}
            teamId={scope.teamId}
            categories={categories}
            writable={!offline}
            history={history && !offline}
            busy={apply.isPending || Boolean(pending)}
            onEdit={() => setEditing(true)}
            onEnrich={offline || !extras ? undefined : () => void enrichPerson(person)}
            enriching={enriching || apply.isPending}
            onChange={(patch) => {
              const fields = { ...fieldsOf(person), ...patch }

              return submit({ kind: 'person.edit', id: person.id, baseRev: person.rev, fields })
            }}
          />
        ) : (
          <PeopleEmpty
            none={people.length === 0}
            offline={offline}
            onAdd={() => setAdding(true)}
            onMail={findPeople}
          />
        )}
      </section>
      {findDialog}
      {adding && (
        <NewPersonModal
          categories={categories}
          category={category}
          today={today}
          busy={apply.isPending}
          offline={offline}
          extras={extras}
          send={send}
          onCreated={(id) => {
            setAdding(false)
            choose(id)
          }}
          onClose={() => setAdding(false)}
        />
      )}
      {enrichDialog}
      <ConfirmDialog
        open={leaving}
        title={t('Discard changes?')}
        description={t('The changes to this person have not been saved.')}
        confirmLabel={t('Discard')}
        destructive
        onConfirm={() => {
          if (selected) discardDraft(draftKey(scope, selected))
          dirty.current = false
          setEditing(false)
        }}
        onClose={() => setLeaving(false)}
      />
    </div>
  )
}
