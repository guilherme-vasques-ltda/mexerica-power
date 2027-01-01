import { useMutation, useQuery } from '@tanstack/react-query'
import { useImperativeHandle, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useTeamRole } from '../../hooks/useTeamRole'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { ReferencePicker } from '../wiki/References'

import { addNote, addPrivateNote, dropNote, editNote, editPrivateNote } from './client'
import { NOTE_LIMITS } from './contract'
import { EditedElsewhere } from './EditedElsewhere'
import { hasComputer } from '../computer/here'
import { VaultInApp } from '../computer/VaultInApp'
import { draftOver, unsavedText } from './note-editing'
import { asItem, readOnlyNotes } from './note-item'
import { NoteList } from './NoteList'
import { PrivateNotes } from './PrivateNotes'
import { refreshProjectWiki } from './decision-queries'
import { useCapability, projectNotesQuery, usePrivateNotesEnabled } from './queries'
import { projectGone } from './save-error'

import type { NoteDraft, NoteKind, ProjectNote } from './contract'
import type { Audience, Editing } from './note-editing'
import type { Ref } from 'react'

export type NoteInProgress = {
  unsaved: string | null
  focus: () => void
}

type Props = { teamId: string; projectId: string; ref?: Ref<NoteInProgress> }
export function ProjectNotes(props: Props) {
  const userId = useCurrentUser()?.id ?? ''

  return (
    <ScopedNotes
      key={JSON.stringify([props.teamId, userId, props.projectId])}
      {...props}
      userId={userId}
    />
  )
}

function ScopedNotes({ teamId, projectId, ref, userId }: Props & { userId: string }) {
  const [state, setState] = useState<'active' | 'forgotten'>('active')
  const [draft, setDraft] = useState<NoteDraft>({ kind: 'decision', text: '' })
  const [editing, setEditing] = useState<Editing>()
  const [next, setNext] = useState<Editing>()
  const field = useRef<HTMLTextAreaElement>(null)
  const role = useTeamRole(teamId)
  const reader = useCapability(teamId, 'wikiReader') || role === 'VIEWER'
  const privateNotes = usePrivateNotesEnabled(teamId)
  const [chosen, setAudience] = useState<Audience>('me')
  const audience: Audience = editing?.audience ?? (privateNotes ? chosen : 'project')
  const notes = useQuery(projectNotesQuery(teamId, userId, projectId, state), queryClient)
  const wiki =
    useCapability(teamId, 'projectWiki') &&
    notes.data?.every((n) => n.references !== undefined) === true
  const refresh = () => refreshProjectWiki({ teamId, userId, projectId })
  // Someone else may change or forget the note meanwhile: the typed text stays and can be saved.
  const opened = editing?.audience === 'project' ? editing.note : undefined
  const now = opened && notes.data?.find((n) => n.id === opened.id)
  const gone = Boolean(opened && state === 'active' && notes.isSuccess && !now)
  const save = useMutation(
    {
      mutationFn: () => {
        if (editing?.audience === 'me')
          return editPrivateNote(teamId, projectId, editing.note, draft)
        if (opened && !gone)
          return now
            ? editNote(teamId, projectId, now, draftOver(draft, opened, now))
            : editNote(teamId, projectId, opened, draft)

        return audience === 'me'
          ? addPrivateNote(teamId, projectId, draft)
          : addNote(teamId, projectId, draft)
      },
      onSuccess: async () => {
        setDraft({ kind: draft.kind, text: '' })
        setEditing(undefined)
        await refresh()
      },
      onError: (error: unknown) => {
        toast.apiError(t('Could not save the note'), editing && !gone ? error : projectGone(error))
        if (opened) void refresh()
      },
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
  const review = useMutation(
    {
      mutationFn: ({ note, refs }: { note: ProjectNote; refs: NoteDraft['references'] }) =>
        editNote(teamId, projectId, note, { text: note.text, kind: note.kind, references: refs }),
      onSuccess: refresh,
      onError: (error: unknown) => toast.apiError(t('Could not save the note'), error),
    },
    queryClient,
  )
  const busy = save.isPending || drop.isPending || review.isPending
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
    setDraft({
      kind: target.note.kind,
      text: target.note.text,
      ...(wiki && target.audience === 'project' ? { references: target.note.references } : {}),
    })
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
      {privateNotes && state === 'active' && !hasComputer() && <VaultInApp />}
      {privateNotes && state === 'active' && hasComputer() && (
        <PrivateNotes
          teamId={teamId}
          projectId={projectId}
          busy={busy}
          onEdit={(note) => askEdit({ audience: 'me', note })}
        />
      )}
      {notes.isError ? (
        <div role="alert">
          {t('Some items could not be loaded.')}
          <Button size="xs" onClick={() => void notes.refetch()}>
            {t('Try again')}
          </Button>
        </div>
      ) : (
        <NoteList
          key={state}
          projectId={projectId}
          teamId={teamId}
          notes={reader ? readOnlyNotes(notes.data) : (notes.data ?? [])}
          wiki={wiki && state === 'active'}
          active={state === 'active'}
          busy={busy}
          edit={(note) => askEdit({ audience: 'project', note })}
          drop={(note, purge) => drop.mutate({ note, purge })}
          confirm={(note, refs) => review.mutate({ note, refs })}
        />
      )}
      {notes.isSuccess && notes.data.length === 0 && (
        <p className="text-[12px] text-secondary">{t('Nothing saved yet.')}</p>
      )}
      {state === 'active' &&
        (audience === 'me' || (!notes.isError && (!editing || notes.isSuccess))) && (
          <div className="space-y-1.5">
            {opened && !save.isPending && <EditedElsewhere opened={opened} now={now} />}
            <div className="flex items-center gap-2">
              <AppSelect
                size="sm"
                value={draft.kind}
                ariaLabel={t('Kind')}
                options={kinds}
                disabled={busy || (reader && audience === 'project')}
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
                  onValueChange={(value) => {
                    setAudience(value as Audience)
                    setDraft({ text: draft.text, kind: draft.kind })
                  }}
                />
              )}
              <span className="ml-auto text-[11px] text-tertiary">
                {draft.text.length}/{limit}
              </span>
            </div>
            {wiki && audience === 'project' && !reader && !notes.isError && (
              <ReferencePicker
                items={(notes.data ?? []).filter((n) => n.id !== editing?.note.id).map(asItem)}
                selected={draft.references ?? []}
                disabled={busy}
                max={47}
                onChange={(references) => setDraft({ ...draft, references })}
              />
            )}
            <textarea
              disabled={busy || (reader && audience === 'project')}
              ref={field}
              rows={2}
              maxLength={limit}
              aria-label={editing && !gone ? t('Edit note') : t('New note')}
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
                disabled={
                  busy ||
                  (audience === 'project' && (reader || notes.isError)) ||
                  !draft.text.trim() ||
                  draft.text.length > limit
                }
                onClick={() => save.mutate()}
              >
                {editing && !gone ? t('Save') : t('Add')}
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
