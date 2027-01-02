import { Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { draftKey, dropDraft, keepDraft, takeDraft } from './drafts'
import { fieldsOf, invalidFields } from './labels'
import { PersonForm } from './PersonForm'

import type { Category } from '../personal-areas/categories'
import type { PeopleScope, Person, PersonFields } from './contract'

type Kept = { base: Person; draft: PersonFields }

export function PersonEditor({
  scope,
  person,
  categories,
  today,
  busy,
  offline,
  extras,
  onDirty,
  onSave,
  onDelete,
  onBack,
  onSaved,
}: {
  scope: PeopleScope
  person: Person
  categories: readonly Category[]
  today: string
  busy: boolean
  offline: boolean
  extras: boolean
  onDirty: (dirty: boolean) => void
  onSave: (fields: PersonFields, baseRev: number) => Promise<boolean>
  onDelete: () => Promise<void>
  onBack: () => void
  onSaved: () => void
}) {
  const key = draftKey(scope, person.id)
  const [kept] = useState(() => takeDraft<Kept>(key))
  const [draft, setDraft] = useState(() => kept?.draft ?? fieldsOf(person))
  const [base, setBase] = useState(() => kept?.base ?? person)
  const latest = useRef({ dirty: false, base, draft })
  const [confirmDelete, setConfirmDelete] = useState(false)
  const dirty = JSON.stringify(draft) !== JSON.stringify(fieldsOf(base))
  const changedElsewhere = person.rev !== base.rev
  const invalid = invalidFields(draft)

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

  const patch = (next: Partial<PersonFields>) => setDraft((current) => ({ ...current, ...next }))

  async function save() {
    if (!dirty || invalid || busy || offline) return
    const sent = draft

    if (await onSave(sent, base.rev)) {
      dropDraft(key)
      latest.current = { dirty: false, base, draft: sent }
      setBase({ ...person, ...sent })
      onSaved()
    }
  }

  return (
    <form
      className="personal-area-vars flex flex-col gap-5 px-5"
      aria-label={t('Details of {name}', { name: person.name })}
      onSubmit={(event) => event.preventDefault()}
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
      <PersonForm
        draft={draft}
        categories={categories}
        today={today}
        contact={extras}
        onChange={patch}
      />

      <div className="sticky bottom-0 flex items-center gap-2 border-t border-main bg-surface py-3">
        <span className="flex-1 text-[12px] text-tertiary" role="status">
          {busy ? t('Saving…') : dirty ? t('Unsaved changes') : t('Saved')}
        </span>
        <Button variant="ghost" onClick={onBack}>
          {t('Cancel')}
        </Button>
        <Button disabled={!dirty || invalid || busy || offline} onClick={() => void save()}>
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
