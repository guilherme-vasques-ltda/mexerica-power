import { useQuery } from '@tanstack/react-query'
import { NotebookPen } from 'lucide-react'
import { useEffect } from 'react'

import { EmptyState } from '../../components/EmptyState'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { denied, notesCapabilityQuery, notesKeys, notesListQuery } from './client'
import { dropScopeDrafts } from './drafts'
import { NotesContent } from './NotesContent'

import type { NotesScope } from './contract'

type Props = { scope: NotesScope; onOpenTask?: (id: string) => void }

export function PersonalNotesPage(props: Props) {
  return <ScopedNotes key={JSON.stringify(notesKeys.all(props.scope))} {...props} />
}

function ScopedNotes({ scope, onOpenTask }: Props) {
  const access = useQuery(notesCapabilityQuery(scope), queryClient)
  const list = useQuery({ ...notesListQuery(scope), enabled: access.data != null }, queryClient)
  const refused = access.data === null || denied(list.error)

  useEffect(() => {
    if (refused) dropScopeDrafts(scope)
  }, [refused, scope])

  if (refused)
    return (
      <EmptyState
        icon={NotebookPen}
        title={t('Notes')}
        description={t('Notes is not available for this account in this team.')}
      />
    )
  if (!list.data && (access.isError || list.isError))
    return (
      <EmptyState
        icon={NotebookPen}
        title={t('Notes')}
        description={t('Could not load your notes. Check your connection.')}
        primaryAction={{
          label: t('Try again'),
          onClick: () => void queryClient.invalidateQueries({ queryKey: notesKeys.all(scope) }),
        }}
      />
    )
  if (!list.data)
    return (
      <p role="status" className="p-6 text-[13px] text-secondary">
        {t('Loading notes…')}
      </p>
    )

  return (
    <NotesContent
      scope={scope}
      onOpenTask={onOpenTask}
      notes={list.data}
      teamName={access.data?.teamName}
      extras={access.data?.extras ?? false}
      summary={access.data?.summary ?? false}
      offline={access.isError || list.isError}
    />
  )
}
