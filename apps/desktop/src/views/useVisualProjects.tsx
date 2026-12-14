import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../components/ui/button'
import { AppSelect } from '../components/ui/select'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { t } from '../i18n'
import { queryClient } from '../lib/query/client'
import { WEB_BASE_URL } from '../lib/webBaseUrl'
import {
  projectNotesQuery,
  useProjectNotesEnabled,
  useServerProjects,
} from '../mexerica/projects/queries'

import type { Target } from './VisualProject'

export function useVisualProjects({ teamId, path }: Target) {
  const [project, setProject] = useState('')
  const user = useCurrentUser()?.id ?? ''
  const projects = useServerProjects(teamId)
  const enabled = useProjectNotesEnabled(teamId)
  const active = enabled && projects.some((p) => p.id === project)
  const notes = useQuery(
    { ...projectNotesQuery(teamId, user, project, 'active'), enabled: active },
    queryClient,
  )
  const links = new Set(notes.data?.map((n) => n.text.split('\n').at(-1)))
  const filter = enabled && projects.length > 0 && (
    <div className="flex items-center gap-2 px-4 py-2 text-xs">
      <span>{t('Project')}</span>
      <AppSelect
        ariaLabel={t('Project')}
        size="sm"
        value={active ? project : ''}
        options={[
          { value: '', label: t('Show all') },
          ...projects.map((p) => ({ value: p.id, label: p.name })),
        ]}
        onValueChange={setProject}
      />
      {active && notes.isLoading && t('Loading…')}
      {active && notes.isError && (
        <Button size="sm" onClick={() => void notes.refetch()}>
          {t('Try again')}
        </Button>
      )}
    </div>
  )

  return {
    filter,
    includes: (item: { id: string }) =>
      !active || links.has(`${WEB_BASE_URL}/teams/${teamId}/${path}/${item.id}`),
  }
}
