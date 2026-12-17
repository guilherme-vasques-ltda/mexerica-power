import { ArrowLeft, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { CategoryPicker } from '../personal-areas/CategoryPicker'

import { validDate } from './dates'
import { draftKey, dropDraft, keepDraft, takeDraft } from './drafts'
import { fieldsOf } from './labels'
import { PersonDates } from './PersonDates'
import { PersonRoutines } from './PersonRoutines'

import type { PeopleScope, Person, PersonFields } from './contract'
import type { Category } from '../personal-areas/categories'

type Kept = { base: Person; draft: PersonFields }

export function PersonEditor({
  scope,
  person,
  categories,
  today,
  busy,
  offline,
  onDirty,
  onSave,
  onDelete,
  onBack,
}: {
  scope: PeopleScope
  person: Person
  categories: readonly Category[]
  today: string
  busy: boolean
  offline: boolean
  onDirty: (dirty: boolean) => void
  onSave: (fields: PersonFields, baseRev: number) => Promise<boolean>
  onDelete: () => Promise<void>
  onBack: () => void
}) {
  const key = draftKey(scope, person.id)
  const [kept] = useState(() => takeDraft<Kept>(key))
  const [draft, setDraft] = useState(() => kept?.draft ?? fieldsOf(person))
  const [base, setBase] = useState(() => kept?.base ?? person)
  const latest = useRef({ dirty: false, base, draft })
  const [confirmDelete, setConfirmDelete] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)
  const dirty = JSON.stringify(draft) !== JSON.stringify(fieldsOf(base))
  const changedElsewhere = person.rev !== base.rev
  const invalid =
    !draft.name.trim() ||
    draft.dates.some((date) => !validDate(date) || !date.label.trim()) ||
    draft.routines.some((routine) => !routine.label.trim() || !routine.start || routine.every < 1)

  if (!dirty && person.rev !== base.rev) {
    setBase(person)
    setDraft(fieldsOf(person))
  }
  useEffect(() => {
    onDirty(dirty)
    latest.current = { dirty, base, draft }
  }, [dirty, onDirty, base, draft])
  useEffect(
    () => () => {
      const { dirty: unsaved, base: from, draft: changes } = latest.current

      if (unsaved) keepDraft(key, { base: from, draft: changes } satisfies Kept)
    },
    [key],
  )
  useEffect(() => {
    nameRef.current?.focus()
  }, [])

  const patch = (next: Partial<PersonFields>) => setDraft((current) => ({ ...current, ...next }))

  async function save() {
    if (!dirty || invalid || busy || offline) return
    const sent = draft

    if (await onSave(sent, base.rev)) {
      dropDraft(key)
      setBase({ ...person, ...sent })
    }
  }

  return (
    <form
      className="mx-auto flex max-w-[760px] flex-col gap-6 px-8 py-7 max-md:px-4"
      aria-label={t('Details of {name}', { name: person.name })}
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
      onKeyDown={(event) => {
        if (!event.currentTarget.contains(event.target as Node)) return
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
          event.preventDefault()
          void save()
        } else if (event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault()
          onBack()
        }
      }}
    >
      <div className="flex items-center gap-2">
        <span className="md:hidden">
          <IconButton
            label={t('Back to the list')}
            icon={<ArrowLeft aria-hidden />}
            onClick={onBack}
          />
        </span>
        <h2 className="min-w-0 flex-1 truncate text-[24px] font-bold tracking-tight">
          {draft.name || person.name}
        </h2>
        <IconButton
          label={t('Delete person')}
          icon={<Trash2 aria-hidden />}
          disabled={busy || offline}
          onClick={() => setConfirmDelete(true)}
        />
      </div>
      {changedElsewhere && dirty && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 rounded-md border border-main p-3 text-[12.5px]"
        >
          <span className="flex-1">
            {t('This person changed elsewhere. Your changes are still here.')}
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setBase(person)
              setDraft(fieldsOf(person))
            }}
          >
            {t('Use the saved version')}
          </Button>
          <Button size="sm" disabled={invalid || busy || offline} onClick={() => setBase(person)}>
            {t('Keep mine')}
          </Button>
        </div>
      )}
      <label className="flex flex-col gap-1 text-[12px] text-secondary">
        {t('Name')}
        <input
          ref={nameRef}
          className={`${fieldClass} h-9`}
          value={draft.name}
          maxLength={120}
          aria-invalid={!draft.name.trim()}
          onChange={(event) => patch({ name: event.target.value })}
        />
      </label>
      <CategoryPicker
        kind="people"
        categories={categories}
        value={draft.relation}
        maxLength={60}
        onChange={(relation) => patch({ relation })}
      />
      <label className="flex flex-col gap-1 text-[12px] text-secondary">
        {t('Notes')}
        <textarea
          className={`${fieldClass} min-h-20 py-2`}
          value={draft.notes}
          maxLength={4000}
          onChange={(event) => patch({ notes: event.target.value })}
        />
      </label>

      <PersonDates dates={draft.dates} today={today} onChange={(dates) => patch({ dates })} />

      <PersonRoutines
        routines={draft.routines}
        today={today}
        onChange={(routines) => patch({ routines })}
      />

      <div className="sticky bottom-0 flex items-center gap-2 border-t border-main bg-surface py-3">
        <span className="flex-1 text-[12px] text-tertiary" role="status">
          {busy ? t('Saving…') : dirty ? t('Unsaved changes') : t('Saved')}
        </span>
        <Button variant="ghost" disabled={!dirty || busy} onClick={() => setDraft(fieldsOf(base))}>
          {t('Undo changes')}
        </Button>
        <Button type="submit" disabled={!dirty || invalid || busy || offline}>
          {t('Save')}
        </Button>
      </div>
      <ConfirmDialog
        open={confirmDelete}
        title={t('Delete {name}?', { name: person.name })}
        description={t(
          'Their dates and routines are deleted too. No account or team member is affected.',
        )}
        confirmLabel={t('Delete')}
        destructive
        onConfirm={onDelete}
        onClose={() => setConfirmDelete(false)}
      />
    </form>
  )
}
