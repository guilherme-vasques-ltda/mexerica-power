// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useRef, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { CategoryPicker } from '../personal-areas/CategoryPicker'

import { applyOperation, describe } from './actions'
import { newOperation } from './client'
import { MAX_BODY } from './contract'
import { NoteStyle } from './NoteStyle'

import type { Category } from '../personal-areas/categories'
import type { NoteFields, NotesOperation, NotesScope } from './contract'

/** Writes a new note in a dialog; nothing is sent until Save. */
export function NewNoteModal({
  scope,
  categories,
  category,
  offline,
  extras,
  onClose,
}: {
  scope: NotesScope
  categories: readonly Category[]
  category: string
  offline: boolean
  extras: boolean
  onClose: (saved: boolean) => void
}) {
  const [fields, setFields] = useState<NoteFields>(() => ({
    title: '',
    body: '',
    category,
    ...(extras ? { color: '', pinned: false, archived: false } : {}),
  }))
  const [saving, setSaving] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const request = useRef<{ fields: NoteFields; operation: NotesOperation } | undefined>(undefined)
  const empty = !fields.title.trim() && !fields.body.trim()
  const edit = (next: Partial<NoteFields>) => setFields((current) => ({ ...current, ...next }))

  async function save() {
    if (empty || saving || offline) return
    const sent = { ...fields, title: fields.title.trim() }

    if (JSON.stringify(request.current?.fields) !== JSON.stringify(sent))
      request.current = {
        fields: sent,
        operation: newOperation({ kind: 'note.create', id: crypto.randomUUID(), fields: sent }),
      }
    setSaving(true)
    try {
      await applyOperation(scope, request.current!.operation)
    } catch (error) {
      toast.error(t('Note not created'), describe(error))

      return
    } finally {
      setSaving(false)
    }
    onClose(true)
  }

  const cancel = () => (empty ? onClose(false) : setLeaving(true))

  return (
    <Modal
      open
      title={t('New note')}
      width={600}
      onClose={cancel}
      footer={
        <div className="flex items-center justify-end gap-2 px-5 py-3">
          <Button variant="ghost" onClick={cancel}>
            {t('Cancel')}
          </Button>
          <Button disabled={empty || saving || offline} onClick={() => void save()}>
            {saving ? t('Saving…') : t('Save')}
          </Button>
        </div>
      }
    >
      <div
        className="personal-area-vars flex flex-col gap-3 px-5 pb-4"
        onKeyDown={(event) => {
          const shortcut = event.metaKey || event.ctrlKey

          if (shortcut && (event.key === 'Enter' || event.key.toLowerCase() === 's')) {
            event.preventDefault()
            void save()
          }
        }}
      >
        <div className="note-paper" data-color={fields.color || undefined}>
          <input
            className={`${fieldClass} h-11 text-[20px] font-semibold`}
            aria-label={t('Title')}
            placeholder={t('Title')}
            value={fields.title}
            maxLength={200}
            readOnly={saving}
            onChange={(event) => edit({ title: event.target.value })}
          />
          <textarea
            className={`${fieldClass} min-h-[140px] resize-y py-2 text-[15px] leading-relaxed`}
            aria-label={t('Note text')}
            placeholder={t('Write here…')}
            value={fields.body}
            maxLength={MAX_BODY}
            readOnly={saving}
            onChange={(event) => edit({ body: event.target.value })}
          />
        </div>
        <CategoryPicker
          kind="notes"
          categories={categories}
          value={fields.category}
          maxLength={40}
          disabled={saving}
          onChange={(value) => edit({ category: value })}
        />
        {fields.color !== undefined && (
          <NoteStyle
            value={{ color: fields.color, pinned: fields.pinned ?? false, archived: false }}
            archive={false}
            disabled={saving}
            onChange={edit}
          />
        )}
        {offline && (
          <p role="status" className="text-[12px] text-tertiary">
            {t('No connection. Your changes stay here and saving waits until it is back.')}
          </p>
        )}
      </div>
      <ConfirmDialog
        open={leaving}
        title={t('Discard this note?')}
        description={t('What you wrote in this new note is not saved.')}
        confirmLabel={t('Discard')}
        destructive
        onConfirm={() => onClose(false)}
        onClose={() => setLeaving(false)}
      />
    </Modal>
  )
}
