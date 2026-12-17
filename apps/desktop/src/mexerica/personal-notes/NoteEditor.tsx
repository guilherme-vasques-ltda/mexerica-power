import { ArrowLeft, Trash2 } from 'lucide-react'
import { useEffect, useReducer, useRef, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'

import { apply, describe, fieldsOf, when } from './actions'
import { notesCall, NotesError, transient } from './client'
import { MAX_BODY } from './contract'
import { discardDraft, draftKey, dropDraft, keepDraft, takeDraft } from './drafts'
import { createSaver } from './saver'

import type { Note, NoteFields, NotesScope } from './contract'
import type { SaveResult } from './saver'

type Props = { scope: NotesScope }
/** What the page may ask of the note open beside it. */
export type OpenNote = { flush: () => Promise<boolean>; discard: () => void }
type Kept = { base: { rev: number; fields: NoteFields }; draft: NoteFields }

export function NoteEditor({
  scope,
  note,
  register,
  offline,
  onGone,
  onBack,
}: Props & {
  note: Note
  register: (note: OpenNote | null) => void
  offline: boolean
  onGone: () => void
  onBack: () => void
}) {
  const [, rerender] = useReducer((count: number) => count + 1, 0)
  const [server, setServer] = useState<Note>()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const titleRef = useRef<HTMLInputElement>(null)
  const key = draftKey(scope, note.id)
  const [kept] = useState(() => takeDraft<Kept>(key))
  const offlineNow = useRef(offline)
  const thrownAway = useRef(false)
  const [saver] = useState(() =>
    createSaver(
      kept?.base ?? { rev: note.rev, fields: fieldsOf(note) },
      async (fields, baseRev): Promise<SaveResult> => {
        try {
          const { rev } = await apply(scope, { kind: 'note.edit', id: note.id, baseRev, fields })

          return { kind: 'saved', rev: rev ?? baseRev }
        } catch (error) {
          if (error instanceof NotesError && error.code === 'personal_notes_conflict') {
            try {
              setServer((await notesCall(scope, { kind: 'read', id: note.id })) as Note)
            } catch {
              return { kind: 'failed' }
            }

            return { kind: 'conflict' }
          }
          if (error instanceof NotesError && error.code === 'personal_notes_gone') {
            toast.error(
              t('This note was deleted elsewhere'),
              t('Your text is still on screen. Copy it before leaving.'),
            )

            return { kind: 'gone' }
          }
          if (!transient(error)) toast.error(t('Not saved'), describe(error))

          return { kind: transient(error) ? 'failed' : 'refused' }
        }
      },
      rerender,
      kept?.draft,
    ),
  )
  const draft = saver.draft
  const status = saver.status

  useEffect(() => {
    offlineNow.current = offline
  }, [offline])
  useEffect(() => {
    saver.open()

    return () => {
      saver.detach()
      if (thrownAway.current || saver.status === 'saved') return
      keepDraft(key, { base: saver.base, draft: saver.draft } satisfies Kept)
      if (offlineNow.current || saver.status === 'conflict') return
      void saver.flush().then((status) => {
        if (status === 'saved') dropDraft(key)
      })
    }
  }, [saver, key])
  useEffect(() => {
    register({
      flush: async () => !offlineNow.current && (await saver.flush()) === 'saved',
      discard: () => {
        thrownAway.current = true
        saver.close()
        discardDraft(key)
      },
    })
  }, [register, saver, key])
  useEffect(() => {
    titleRef.current?.focus()
  }, [])
  useEffect(() => {
    if (offline || status !== 'dirty') return
    const timer = window.setTimeout(() => void saver.flush(), 1_000)

    return () => window.clearTimeout(timer)
  }, [saver, status, draft, offline])
  useEffect(() => {
    if (!offline && saver.status === 'failed') void saver.flush()
  }, [offline, saver])

  const edit = (next: Partial<NoteFields>) => saver.edit({ ...saver.draft, ...next })
  const label = {
    saved: t('Saved'),
    dirty: t('Unsaved changes'),
    saving: t('Saving…'),
    failed: t('Not saved'),
    conflict: t('Changed elsewhere'),
  }[status]

  return (
    <div
      className="mx-auto flex h-full max-w-[760px] flex-col gap-3 p-6"
      onKeyDown={(event) => {
        if (!event.currentTarget.contains(event.target as Node)) return
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
          event.preventDefault()
          if (!offline) void saver.flush()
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
        <input
          ref={titleRef}
          className="h-9 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1 text-[18px] font-semibold outline-none focus:border-line-focus"
          aria-label={t('Title')}
          placeholder={t('Untitled note')}
          value={draft.title}
          maxLength={200}
          readOnly={status === 'conflict'}
          onChange={(event) => edit({ title: event.target.value })}
        />
        <IconButton
          label={t('Delete note')}
          icon={<Trash2 aria-hidden />}
          onClick={() => setConfirmDelete(true)}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[12px] text-tertiary">
        <input
          className={`${fieldClass} h-7 w-44`}
          aria-label={t('Category')}
          placeholder={t('Category (optional)')}
          value={draft.category}
          maxLength={40}
          readOnly={status === 'conflict'}
          onChange={(event) => edit({ category: event.target.value })}
        />
        <span className="flex-1" role="status" aria-live="polite">
          {label} · {t('Edited {date}', { date: when(note.updatedAt) })}
        </span>
        {status === 'failed' && (
          <Button
            size="xs"
            variant="secondary"
            disabled={offline}
            onClick={() => void saver.flush()}
          >
            {t('Try again')}
          </Button>
        )}
      </div>
      {status === 'conflict' && server && (
        <section
          aria-label={t('Compare versions')}
          className="flex flex-col gap-2 rounded-md border border-main p-3 text-[12.5px]"
        >
          <p>
            {t('This note changed elsewhere while you were writing. Choose which version stays.')}
          </p>
          <div className="grid gap-2 md:grid-cols-2">
            <div>
              <h3 className="mb-1 font-semibold">{t('Your version')}</h3>
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded bg-surface-sunken p-2 font-sans">
                {[draft.title, draft.body].filter(Boolean).join('\n\n')}
              </pre>
            </div>
            <div>
              <h3 className="mb-1 font-semibold">{t('Saved version')}</h3>
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded bg-surface-sunken p-2 font-sans">
                {[server.title, server.body].filter(Boolean).join('\n\n')}
              </pre>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() => {
                saver.rebase({ rev: server.rev, fields: fieldsOf(server) }, true)
                void saver.flush()
              }}
            >
              {t('Keep mine')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => saver.rebase({ rev: server.rev, fields: fieldsOf(server) }, false)}
            >
              {t('Use the saved version')}
            </Button>
          </div>
        </section>
      )}
      <textarea
        className={`${fieldClass} min-h-[320px] flex-1 resize-none py-3 text-[14px] leading-relaxed`}
        aria-label={t('Note text')}
        placeholder={t('Write here…')}
        value={draft.body}
        maxLength={MAX_BODY}
        readOnly={status === 'conflict'}
        onChange={(event) => edit({ body: event.target.value })}
      />
      <p className="text-right text-[11px] text-tertiary">
        {t('{count} of {max} characters', {
          count: draft.body.length.toLocaleString(locale),
          max: MAX_BODY.toLocaleString(locale),
        })}
      </p>
      <ConfirmDialog
        open={confirmDelete}
        title={t('Delete this note?')}
        description={t('The note is deleted for good. This cannot be undone.')}
        confirmLabel={t('Delete')}
        destructive
        onConfirm={async () => {
          try {
            await apply(scope, { kind: 'note.delete', id: note.id, baseRev: saver.base.rev })
            thrownAway.current = true
            saver.close()
            discardDraft(key)
            register(null)
            onGone()
          } catch (error) {
            toast.error(
              t('Not deleted'),
              error instanceof NotesError && error.code === 'personal_notes_conflict'
                ? t('This note changed elsewhere. Review it before deleting.')
                : describe(error),
            )
          }
        }}
        onClose={() => setConfirmDelete(false)}
      />
    </div>
  )
}
