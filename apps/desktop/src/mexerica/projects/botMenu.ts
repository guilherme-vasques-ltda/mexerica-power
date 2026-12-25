import { Check } from 'lucide-react'
import { createElement } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { moveBotToProject } from './client'
import { projectKeys } from './queries'
import { projectGone } from './save-error'

import type { ServerProject } from './contract'
import type { ContextMenuItem } from '../../components/ContextMenu'
import type { Item } from '../../components/sidebar/types'

const here = createElement(Check, { className: 'size-3.5', strokeWidth: 2.4 })

function move(teamId: string, sessionId: string, projectId: string | null) {
  moveBotToProject(teamId, sessionId, projectId).then(
    () => void queryClient.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) }),
    (error: unknown) => toast.apiError(t('Could not move the Bot'), projectGone(error)),
  )
}

/**
 * "Project" in a Bot's menu: each project the person sees and "No project". Nothing when the
 * server keeps no projects, and for a row that is no Bot of its own. Only its owner moves a Bot, so
 * a teammate's names the project it is in and offers no other. It reads what Tasks already holds,
 * so a menu opened on a row has what that list shows.
 */
export function botProjectItems(teamId: string, userId: string, item: Item): ContextMenuItem[] {
  const projects = queryClient.getQueryData<ServerProject[]>(projectKeys.list(teamId, userId))
  const sessionId = item.key.startsWith('agent-session:')
    ? item.key.slice('agent-session:'.length)
    : null

  if (!projects?.length || !sessionId || !item.bot || item.task || item.botNested) return []
  const current = item.mexericaProjectId ?? null
  const theirs = item.readOnlyChat === true
  const listed = theirs ? projects.filter((project) => project.id === current) : projects

  if (!listed.length) return []

  return [
    { key: 'project', header: true, label: t('Project') },
    ...listed.map((project) => ({
      key: `project:${project.id}`,
      label: project.name,
      hint: current === project.id ? here : undefined,
      disabled: theirs,
      onSelect: () => move(teamId, sessionId, project.id),
    })),
    ...(theirs
      ? []
      : [
          {
            key: 'project:none',
            label: t('No project'),
            hint: current === null ? here : undefined,
            onSelect: () => move(teamId, sessionId, null),
          },
        ]),
    { key: 'project:end', separator: true as const },
  ]
}
