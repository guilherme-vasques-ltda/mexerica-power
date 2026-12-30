// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Trash2 } from 'lucide-react'
import { useEffect, useReducer, useRef, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { MeetingNextSteps } from '../meetings/MeetingNextSteps'
import { MeetingSummaryLine } from '../meetings/MeetingSummary'
import { CategoryPicker } from '../personal-areas/CategoryPicker'

import { apply, describe, fieldsOf, saveNote, when } from './actions'
import { notesCall, NotesError } from './client'
import { MAX_BODY } from './contract'
import { discardDraft, draftKey, dropDraft, keepDraft, takeDraft } from './drafts'
import { NoteBody } from './NoteBody'
import { NoteStyle } from './NoteStyle'
import { createSaver } from './saver'

import type { Category } from '../personal-areas/categories'
import type { Note, NoteFields, NotesScope } from './contract'

type Props = { scope: NotesScope }
/** What the page may ask of the note open beside it. */
export type OpenNote = { flush: () => Promise<boolean>; discard: () => void }
type Saver = ReturnType<typeof createSaver>

export function NoteEditor({
  scope,
  note,
  categories,
  register,
  offline,
  summary,
  onGone,
  onBack,
  onOpenTask,
}: Props & {
  note: Note
  categories: readonly Category[]
  register: (note: OpenNote | null) => void
  offline: boolean
  /** The server can summarize a recording. */
  summary: boolean
  onGone: () => void
  onBack: () => void
  onOpenTask?: (id: string) => void
}) {
  const [, rerender] = useReducer((count: number) => count + 1, 0)
  const [server, setServer] = useState<Note>()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const titleRef = useRef<HTMLTextAreaElement>(null)
  const key = draftKey(scope, note.id)
  const thrownAway = useRef(false)
  const [saver] = useState(
    () =>
      takeDraft<Saver>(key) ??
      createSaver(
        { rev: note.rev, fields: fieldsOf(note) },
        (fields, baseRev, opId) => saveNote(scope, note.id, fields, baseRev, opId),
        () => {},
      ),
  )
  const draft = saver.draft
  const status = saver.status

  useEffect(() => {
    saver.attach(rerender)

    return () => {
      saver.detach()
      if (thrownAway.current || saver.status === 'saved') return
      keepDraft(key, saver)
      if (saver.status === 'conflict') return
      void saver.flush().then((result) => {
        if (result === 'saved') dropDraft(key, saver)
      })
    }
  }, [saver, key])
  useEffect(() => {
    // The note grew elsewhere, as when a recording gets its transcript: followed while nothing here is unsaved.
    if (saver.status === 'saved' && note.rev > saver.base.rev)
      saver.rebase({ rev: note.rev, fields: fieldsOf(note) }, false)
  }, [saver, note])
  useEffect(() => {
    register({
      flush: async () => (await saver.flush()) === 'saved',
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
  useEffect(() => {
    if (status !== 'conflict') return
    let current = true

    notesCall(scope, { kind: 'read', id: note.id }).then(
      (value) => {
        if (current) setServer(value as Note)
      },
      () => undefined,
    )

    return () => {
      current = false
    }
  }, [status, scope, note.id])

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
      className="personal-area-vars flex flex-col gap-3 px-6 pb-5"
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
        <textarea
          rows={1}
          ref={titleRef}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault()
          }}
          className="[field-sizing:content] min-w-0 flex-1 resize-none rounded-md border border-transparent bg-transparent px-1 text-[30px] leading-tight font-bold tracking-tight outline-none focus:border-line-focus"
          aria-label={t('Title')}
          placeholder={t('Untitled note')}
          value={draft.title}
          maxLength={200}
          readOnly={status === 'conflict'}
          onChange={(event) => edit({ title: event.target.value.replace(/[\r\n]+/g, ' ') })}
        />
        <IconButton
          label={t('Delete note')}
          icon={<Trash2 aria-hidden />}
          onClick={() => setConfirmDelete(true)}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[12px] text-tertiary">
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
      <CategoryPicker
        kind="notes"
        categories={categories}
        value={draft.category}
        maxLength={40}
        disabled={status === 'conflict'}
        onChange={(category) => edit({ category })}
      />
      {draft.color !== undefined && (
        <NoteStyle
          value={{
            color: draft.color,
            pinned: draft.pinned ?? false,
            archived: draft.archived ?? false,
          }}
          disabled={status === 'conflict'}
          onChange={edit}
        />
      )}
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
      <MeetingSummaryLine
        scope={scope}
        id={note.id}
        draft={draft}
        available={summary}
        disabled={offline || status === 'conflict'}
        onChange={edit}
      />
      <div className="note-paper" data-color={draft.color || undefined}>
        <NoteBody draft={draft} readOnly={status === 'conflict'} edit={edit} />
      </div>
      <MeetingNextSteps
        scope={scope}
        id={note.id}
        draft={draft}
        disabled={offline}
        onOpenTask={onOpenTask}
      />
      <div className="flex items-center gap-2">
        <p className="flex-1 text-[11px] text-tertiary">
          {t('{count} of {max} characters', {
            count: draft.body.length.toLocaleString(locale),
            max: MAX_BODY.toLocaleString(locale),
          })}
        </p>
        <Button size="sm" variant="secondary" onClick={onBack}>
          {t('Close')}
        </Button>
      </div>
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
