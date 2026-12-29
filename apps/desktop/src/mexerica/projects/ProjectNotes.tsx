// The project's memory on the server (MEP-501): notes and decisions everyone who sees the project
// reads, and the agent gets in a task where every reader sees the project.
import { useMutation, useQuery } from '@tanstack/react-query'
import { Archive, Pencil, Trash2 } from 'lucide-react'
import { useImperativeHandle, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { DecisionCheck } from '../projects-area/deliverables/DecisionCheck'

import { addNote, addPrivateNote, dropNote, editNote, editPrivateNote } from './client'
import { NOTE_LIMITS } from './contract'
import { PrivateNotes } from './PrivateNotes'
import { projectKeys, projectNotesQuery, useCapability, usePrivateNotesEnabled } from './queries'

import type { NoteDraft, NoteKind, ProjectNote } from './contract'
import type { PrivateNote } from './private-contract'
import type { Ref } from 'react'

type Audience = 'me' | 'project'
type Editing =
  | { audience: 'project'; note: ProjectNote }
  | { audience: 'me'; note: PrivateNote & { text: string } }

/** What a page that is about to close asks of the note being written here. */
export type NoteInProgress = {
  /** Says what would be lost, or null when nothing would. */
  unsaved: string | null
  focus: () => void
}

function unsavedText(draft: NoteDraft, editing?: Editing): string | null {
  if (!editing) return draft.text.trim() ? t('What you wrote in this new note is not saved.') : null
  if (draft.text === editing.note.text && draft.kind === editing.note.kind) return null

  return t('This note has changes that are not saved yet.')
}

export function ProjectNotes({
  teamId,
  projectId,
  ref,
}: {
  teamId: string
  projectId: string
  ref?: Ref<NoteInProgress>
}) {
  const userId = useCurrentUser()?.id ?? ''
  const [state, setState] = useState<'active' | 'forgotten'>('active')
  const [draft, setDraft] = useState<NoteDraft>({ kind: 'decision', text: '' })
  const [editing, setEditing] = useState<Editing>()
  const [next, setNext] = useState<Editing>()
  const field = useRef<HTMLTextAreaElement>(null)
  const canCheck = useCapability(teamId, 'decisionDeliveryChecks')
  const privateNotes = usePrivateNotesEnabled(teamId)
  const [chosen, setAudience] = useState<Audience>('me')
  const audience: Audience = editing?.audience ?? (privateNotes ? chosen : 'project')
  const notes = useQuery(projectNotesQuery(teamId, userId, projectId, state), queryClient)
  const refresh = () =>
    queryClient.invalidateQueries({
      queryKey: [...projectKeys.all(teamId, userId), 'notes', projectId],
    })
  const save = useMutation(
    {
      mutationFn: () => {
        if (editing?.audience === 'me')
          return editPrivateNote(teamId, projectId, editing.note, draft)
        if (editing) return editNote(teamId, projectId, editing.note, draft)

        return audience === 'me'
          ? addPrivateNote(teamId, projectId, draft)
          : addNote(teamId, projectId, draft)
      },
      onSuccess: async () => {
        setDraft({ kind: draft.kind, text: '' })
        setEditing(undefined)
        await refresh()
      },
      onError: (error: unknown) => toast.apiError(t('Could not save the note'), error),
    },
    queryClient,
  )
  const drop = useMutation(
    {
      mutationFn: ({ note, purge }: { note: ProjectNote; purge: boolean }) =>
        dropNote(teamId, projectId, note, purge),
      onSuccess: refresh,
      onError: (error: unknown) => toast.apiError(t('Could not remove the note'), error),
    },
    queryClient,
  )
  const busy = save.isPending || drop.isPending
  const unsaved = unsavedText(draft, editing)

  useImperativeHandle(
    ref,
    () => ({
      unsaved,
      focus: () => {
        flushSync(() => setState('active'))
        field.current?.focus()
      },
    }),
    [unsaved],
  )
  const edit = (target: Editing) => {
    setEditing(target)
    setDraft({ kind: target.note.kind, text: target.note.text })
  }
  const askEdit = (target: Editing) => (unsaved ? setNext(target) : edit(target))
  const limit = NOTE_LIMITS[draft.kind]
  const kinds: { value: NoteKind; label: string }[] = [
    { value: 'decision', label: t('Decision') },
    { value: 'note', label: t('Note') },
  ]

  return (
    <div className="space-y-2 border-t border-line-control pt-4">
      <div className="flex items-center justify-between">
        <div className="font-medium">{t('Project memory')}</div>
        <AppSelect
          size="sm"
          value={state}
          ariaLabel={t('Show')}
          options={[
            { value: 'active', label: t('In use') },
            { value: 'forgotten', label: t('Forgotten') },
          ]}
          onValueChange={(value) => setState(value as 'active' | 'forgotten')}
        />
      </div>
      <p className="text-[12px] text-secondary">
        {t(
          'Everyone who sees the project reads these. They also go into tasks where every reader sees the project.',
        )}
      </p>
      {privateNotes && state === 'active' && (
        <PrivateNotes
          teamId={teamId}
          projectId={projectId}
          busy={busy}
          onEdit={(note) => askEdit({ audience: 'me', note })}
        />
      )}
      {(notes.data ?? []).map((note) => (
        <div
          key={note.id}
          className="flex items-start gap-2 rounded-lg bg-surface-sunken px-2.5 py-1.5"
        >
          <span className="mt-0.5 shrink-0 text-[11px] uppercase text-tertiary">
            {note.kind === 'decision' ? t('Decision') : t('Note')}
          </span>
          <span className="min-w-0 flex-1 whitespace-pre-wrap text-[12px]">{note.text}</span>
          {canCheck && state === 'active' && note.kind === 'decision' && (
            <DecisionCheck teamId={teamId} projectId={projectId} note={note} />
          )}
          {note.canManage && state === 'active' && (
            <>
              {!note.structured && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t('Edit')}
                  disabled={busy}
                  onClick={() => askEdit({ audience: 'project', note })}
                >
                  <Pencil className="size-3.5" />
                </Button>
              )}
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t('Forget')}
                disabled={busy}
                onClick={() => drop.mutate({ note, purge: false })}
              >
                <Archive className="size-3.5" />
              </Button>
            </>
          )}
          {note.canManage && state === 'forgotten' && (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t('Delete forever')}
              disabled={busy}
              onClick={() => drop.mutate({ note, purge: true })}
            >
              <Trash2 className="size-3.5" />
            </Button>
          )}
        </div>
      ))}
      {notes.isSuccess && notes.data.length === 0 && (
        <p className="text-[12px] text-secondary">{t('Nothing saved yet.')}</p>
      )}
      {state === 'active' && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <AppSelect
              size="sm"
              value={draft.kind}
              ariaLabel={t('Kind')}
              options={kinds}
              disabled={busy}
              onValueChange={(value) => setDraft({ ...draft, kind: value as NoteKind })}
            />
            {privateNotes && (
              <AppSelect
                size="sm"
                value={audience}
                ariaLabel={t('Who reads it')}
                options={[
                  { value: 'me', label: t('Only me') },
                  { value: 'project', label: t('Project') },
                ]}
                disabled={busy || Boolean(editing)}
                onValueChange={(value) => setAudience(value as Audience)}
              />
            )}
            <span className="ml-auto text-[11px] text-tertiary">
              {draft.text.length}/{limit}
            </span>
          </div>
          <textarea
            ref={field}
            rows={2}
            maxLength={limit}
            aria-label={editing ? t('Edit note') : t('New note')}
            className={`${fieldClass} w-full resize-y p-2.5`}
            value={draft.text}
            onChange={(event) => setDraft({ ...draft, text: event.target.value })}
            placeholder={t('A decision or fact worth keeping for every task in this project')}
          />
          <div className="flex justify-end gap-2">
            {editing && (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setEditing(undefined)
                  setDraft({ kind: draft.kind, text: '' })
                }}
              >
                {t('Cancel')}
              </Button>
            )}
            <Button
              size="sm"
              disabled={busy || !draft.text.trim() || draft.text.length > limit}
              onClick={() => save.mutate()}
            >
              {editing ? t('Save') : t('Add')}
            </Button>
          </div>
        </div>
      )}
      {next && (
        <ConfirmDialog
          open
          title={editing ? t('Discard changes?') : t('Discard this note?')}
          description={unsaved}
          confirmLabel={t('Discard')}
          cancelLabel={t('Keep editing')}
          destructive
          onConfirm={() => edit(next)}
          onClose={() => setNext(undefined)}
        />
      )}
    </div>
  )
}
