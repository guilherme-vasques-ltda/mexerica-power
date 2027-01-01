import { useQuery } from '@tanstack/react-query'
import { NotebookPen } from 'lucide-react'
import { useEffect } from 'react'

import { EmptyState } from '../../components/EmptyState'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { noteQuery } from './client'
import { NoteEditor } from './NoteEditor'

import type { NotesScope } from './contract'
import type { OpenNote } from './NoteEditor'
import type { Category } from '../personal-areas/categories'

type Props = { scope: NotesScope; onOpenTask?: (id: string) => void }

export function NoteLoader({
  scope,
  id,
  categories,
  register,
  offline,
  summary,
  onGone,
  onBack,
  onOpenTask,
}: Props & {
  id: string
  categories: readonly Category[]
  register: (note: OpenNote | null) => void
  offline: boolean
  summary: boolean
  onGone: () => void
  onBack: () => void
}) {
  const note = useQuery(noteQuery(scope, id), queryClient)

  useEffect(() => () => register(null), [register])
  if (note.isPending)
    return (
      <p role="status" className="p-6 text-[13px] text-secondary">
        {t('Opening note…')}
      </p>
    )
  if (!note.data)
    return (
      <EmptyState
        icon={NotebookPen}
        title={t('This note could not be opened')}
        description={t('It may have been deleted, or the connection failed.')}
        primaryAction={{ label: t('Try again'), onClick: () => void note.refetch() }}
      />
    )

  return (
    <NoteEditor
      scope={scope}
      note={note.data}
      categories={categories}
      register={register}
      offline={offline}
      summary={summary}
      onGone={onGone}
      onBack={onBack}
      onOpenTask={onOpenTask}
    />
  )
}
