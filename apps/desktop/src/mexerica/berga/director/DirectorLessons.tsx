import { useMutation, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { IconButton } from '../../../components/ui/icon-button'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { useServerProjects } from '../../projects/queries'

import { addDirectorLesson, editDirectorLesson, removeDirectorLesson } from './director-client'
import { confidenceLabel, scopeLabel } from './director-labels'
import { directorKeys, directorLessonsQuery } from './director-queries'
import { DIRECTOR_LIMITS } from './director-types'
import { LessonForm } from './LessonForm'

import type {
  DirectorLesson,
  DirectorLessonConfidence,
  DirectorLessonInput,
  DirectorLessonPatch,
} from './director-types'

type Target = { sessionId: string; title: string }
type Editing = 'new' | DirectorLesson | null
type LessonWrite =
  | { id: string; expected: string }
  | { lesson: DirectorLessonInput }
  | { id: string; expected: string; lesson: DirectorLessonPatch }

const CONFIDENCE_TONE: Record<DirectorLessonConfidence, string> = {
  high: 'bg-status-success/10 text-status-success',
  medium: 'border border-line-control bg-surface-raised text-secondary',
  low: 'border border-dashed border-line-subtle bg-transparent text-tertiary',
}

function LessonRow({
  lesson,
  location,
  busy,
  onEdit,
  onDelete,
}: {
  lesson: DirectorLesson
  location: string | undefined
  busy: boolean
  onEdit: () => void
  onDelete: () => void
}) {
  return (
    <li className="flex items-start gap-2 rounded-md bg-surface-sunken px-2 py-1.5">
      <div className="min-w-0 flex-1 text-[12.5px]">
        <p className="font-medium text-primary">“{lesson.words}”</p>
        <p className="text-secondary">{lesson.meaning}</p>
        {lesson.evidence && (
          <p
            className="mt-0.5 line-clamp-2 border-l-2 border-line-subtle pl-2 text-[11.5px] text-tertiary"
            title={lesson.evidence}
          >
            “{lesson.evidence}”
          </p>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-tertiary">
          <span>{[scopeLabel(lesson.scope), location].filter(Boolean).join(' · ')}</span>
          {lesson.confidence && (
            <span
              className={clsx(
                'rounded px-1.5 py-0.5 text-[11px] font-medium',
                CONFIDENCE_TONE[lesson.confidence],
              )}
            >
              {confidenceLabel(lesson.confidence)}
            </span>
          )}
          {lesson.confounded && (
            <span className="rounded bg-status-attention/15 px-1.5 py-0.5 text-[11px] font-medium text-status-warning">
              {t('Uncertain attribution|director')}
            </span>
          )}
        </div>
      </div>
      <IconButton
        size="sm"
        label={t('Edit')}
        icon={<Pencil aria-hidden />}
        disabled={busy}
        onClick={onEdit}
      />
      <IconButton
        size="sm"
        label={t('Delete')}
        icon={<Trash2 aria-hidden />}
        disabled={busy}
        onClick={onDelete}
      />
    </li>
  )
}

/** The Director's lessons: what a word or phrase means to this person, for a task, a project or all. */
export function DirectorLessons({
  teamId,
  userId,
  tasks,
  onBack,
}: {
  teamId: string
  userId: string
  tasks: Target[]
  onBack: () => void
}) {
  const lessons = useQuery(directorLessonsQuery(teamId, userId), queryClient)
  const projects = useServerProjects(teamId)
  const [editing, setEditing] = useState<Editing>(null)
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: directorKeys.view(teamId, userId) })
  const write = useMutation(
    {
      mutationFn: async (change: LessonWrite) => {
        if ('id' in change && 'lesson' in change)
          return editDirectorLesson(teamId, change.id, change.lesson, change.expected)
        if ('id' in change) return removeDirectorLesson(teamId, change.id, change.expected)

        return addDirectorLesson(teamId, change.lesson)
      },
      networkMode: 'always',
      onSuccess: () => {
        setEditing(null)
        void refresh()
      },
      onError: (error) => toast.apiError(t('Could not save the lesson.'), error),
    },
    queryClient,
  )
  const list = lessons.data ?? []
  const where = (lesson: DirectorLesson) => {
    if (lesson.scope === 'project')
      return projects.find((project) => project.id === lesson.projectId)?.name
    if (lesson.scope === 'task')
      return tasks.find((task) => task.sessionId === lesson.sessionId)?.title
  }

  return (
    <section aria-labelledby="director-lessons" className="flex min-w-0 flex-1 flex-col gap-2">
      <div className="flex items-center gap-2">
        <h3 id="director-lessons" className="min-w-0 flex-1 text-[13px] font-semibold text-primary">
          {t('Lessons')}
          <span className="ml-1.5 font-medium tabular-nums text-secondary">
            {list.length}/{DIRECTOR_LIMITS.lessons}
          </span>
        </h3>
        <Button
          size="xs"
          variant="secondary"
          disabled={list.length >= DIRECTOR_LIMITS.lessons || editing !== null}
          onClick={() => setEditing('new')}
        >
          {t('New lesson')}
        </Button>
        <Button size="xs" variant="ghost" onClick={onBack}>
          {t('Back')}
        </Button>
      </div>
      {editing === 'new' && (
        <LessonForm
          {...{ tasks, projects }}
          busy={write.isPending}
          onCancel={() => setEditing(null)}
          onSave={(lesson) => write.mutate({ lesson })}
        />
      )}
      {lessons.isPending && (
        <p role="status" className="text-[12.5px] text-secondary">
          {t('Loading…')}
        </p>
      )}
      {lessons.isError && (
        <div className="flex items-center gap-2 text-[12.5px] text-secondary">
          {t('Could not load the lessons.')}
          <Button size="xs" variant="secondary" onClick={() => void lessons.refetch()}>
            {t('Retry')}
          </Button>
        </div>
      )}
      {lessons.data?.length === 0 && editing !== 'new' && (
        <p className="text-xs text-secondary">
          {t('No lessons yet. Teach it what a word means to you, and it uses that from then on.')}
        </p>
      )}
      <ul className="flex flex-col gap-1.5">
        {list.map((lesson) =>
          editing !== 'new' && editing?.id === lesson.id ? (
            <li key={lesson.id}>
              <LessonForm
                {...{ tasks, projects }}
                initial={editing}
                busy={write.isPending}
                onCancel={() => setEditing(null)}
                onSave={(next) =>
                  write.mutate({ id: lesson.id, lesson: next, expected: editing.updatedAt })
                }
              />
            </li>
          ) : (
            <LessonRow
              key={lesson.id}
              lesson={lesson}
              location={where(lesson)}
              busy={write.isPending}
              onEdit={() => setEditing(lesson)}
              onDelete={() => write.mutate({ id: lesson.id, expected: lesson.updatedAt })}
            />
          ),
        )}
      </ul>
    </section>
  )
}
