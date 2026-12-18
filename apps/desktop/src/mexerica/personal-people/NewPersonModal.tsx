import { useRef, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { newOperation } from './client'
import { emptyFields, invalidFields } from './labels'
import { PersonForm } from './PersonForm'

import type { Category } from '../personal-areas/categories'
import type { PeopleOperation, PersonFields } from './contract'

/** Adds a person in a dialog; nothing is sent until Save, and a retry reuses the same request. */
export function NewPersonModal({
  categories,
  category,
  today,
  busy,
  offline,
  extras,
  send,
  onCreated,
  onClose,
}: {
  categories: readonly Category[]
  category: string
  today: string
  busy: boolean
  offline: boolean
  extras: boolean
  send: (operation: PeopleOperation) => Promise<boolean>
  onCreated: (id: string) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState<PersonFields>(() => ({
    ...emptyFields(''),
    relation: category,
  }))
  const [leaving, setLeaving] = useState(false)
  const sending = useRef(false)
  const request = useRef<{ fields: string; operation: PeopleOperation } | undefined>(undefined)
  const invalid = invalidFields(draft)
  const touched =
    JSON.stringify(draft) !== JSON.stringify({ ...emptyFields(''), relation: category })

  async function save() {
    if (invalid || offline || sending.current) return
    const fields = { ...draft, name: draft.name.trim() }
    const sent = JSON.stringify(fields)

    if (request.current?.fields !== sent)
      request.current = {
        fields: sent,
        operation: newOperation({ kind: 'person.create', id: crypto.randomUUID(), fields }),
      }
    const { operation } = request.current

    sending.current = true
    try {
      if (!(await send(operation))) return
    } finally {
      sending.current = false
    }
    onCreated(operation.id)
  }

  const cancel = () => (touched ? setLeaving(true) : onClose())

  return (
    <Modal
      open
      title={t('New person')}
      width={640}
      onClose={cancel}
      footer={
        <div className="flex items-center justify-end gap-2 px-5 py-3">
          <Button variant="ghost" onClick={cancel}>
            {t('Cancel')}
          </Button>
          <Button disabled={invalid || busy || offline} onClick={() => void save()}>
            {busy ? t('Saving…') : t('Save')}
          </Button>
        </div>
      }
    >
      <div
        className="personal-area-vars flex flex-col gap-5 px-5 pb-4"
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
            event.preventDefault()
            void save()
          }
        }}
      >
        <PersonForm
          draft={draft}
          categories={categories}
          today={today}
          contact={extras}
          onChange={(next) => setDraft((current) => ({ ...current, ...next }))}
        />
      </div>
      <ConfirmDialog
        open={leaving}
        title={t('Discard this person?')}
        description={t('What you filled in for this new person is not saved.')}
        confirmLabel={t('Discard')}
        destructive
        onConfirm={onClose}
        onClose={() => setLeaving(false)}
      />
    </Modal>
  )
}
