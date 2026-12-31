// "Decisions and notes": what the team wrote, from the project's own notes query.
import { useQuery } from '@tanstack/react-query'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { projectNotesQuery, useProjectNotesEnabled } from '../../projects/queries'

import { formatShortDay } from './when'
import { WikiBar } from './WikiBar'

import type { ProjectNote, ServerProject } from '../../projects/contract'

export function WikiNotes({
  teamId,
  userId,
  project,
  onOpenNote,
  onMap,
  onOpenChanges,
  onOpenSettings,
  onAsk,
}: {
  teamId: string
  userId: string
  project: Pick<ServerProject, 'id'>
  onOpenNote: (note?: ProjectNote) => void
  onMap: () => void
  onOpenChanges: (pageId?: string) => void
  onOpenSettings: () => void
  onAsk?: () => void
}) {
  const keepsNotes = useProjectNotesEnabled(teamId)
  const notes = useQuery(
    {
      ...projectNotesQuery(teamId, userId, project.id, 'active'),
      enabled: keepsNotes && Boolean(teamId && userId && project.id),
    },
    queryClient,
  )
  const list = (notes.data ?? []).toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))

  return (
    <>
      <WikiBar
        crumb={<span>{t('Decisions and notes')}</span>}
        onAsk={onAsk}
        onMap={onMap}
        onOpenChanges={onOpenChanges}
        onOpenSettings={onOpenSettings}
      />
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[720px] px-6 pt-3 pb-12">
          <h1
            tabIndex={-1}
            className="text-[22px] leading-[1.25] font-bold tracking-[-0.01em] text-primary"
          >
            {t('Decisions and notes')}
          </h1>
          <p className="mt-1 mb-5 text-[15px] leading-[1.5] text-secondary">
            {t('What the team wrote. The Wiki uses these texts and never changes them.')}
          </p>
          {notes.isError && (
            <div>
              <p className="text-[13px] text-secondary">{t('Could not load the notes.')}</p>
              <Button size="sm" variant="secondary" onClick={() => void notes.refetch()}>
                {t('Try again')}
              </Button>
            </div>
          )}
          {!notes.isError && notes.isPending && (
            <p className="text-[13px] text-secondary">{t('Loading…')}</p>
          )}
          {!notes.isError && notes.isSuccess && list.length === 0 && (
            <p className="text-[13px] text-secondary">{t('Nothing saved yet.')}</p>
          )}
          {!notes.isError && list.length > 0 && (
            <ul>
              {list.map((note) => (
                <li key={note.id}>
                  <button
                    type="button"
                    onClick={() => onOpenNote(note)}
                    className="flex w-[calc(100%+16px)] -mx-2 items-baseline gap-2 rounded-lg px-2 py-1.5 text-start text-[13px] outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
                  >
                    <span className="min-w-0 flex-1 text-primary">{note.text}</span>
                    <small className="shrink-0 text-[12.5px] whitespace-nowrap text-secondary">
                      {note.kind === 'decision' ? t('Decision') : t('Note')}
                      {note.updatedAt ? ` · ${formatShortDay(note.updatedAt)}` : ''}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  )
}
