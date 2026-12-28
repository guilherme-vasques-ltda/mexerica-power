// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Plus } from 'lucide-react'
import { useState } from 'react'
import type { ReactNode } from 'react'

import { BoardDownload } from './BoardDownload'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { matchesLifecycle } from '../conversation-lifecycle/contract'
import { LifecycleFilterSwitch } from '../conversation-lifecycle/LifecycleFilterSwitch'
import { useConversationLifecycleEnabled } from '../conversation-lifecycle/preference'
import { createGroup } from '../projects/client'

import { BergaSuggestion } from './BergaSuggestion'
import { Crumbs, NameDialog } from './dialogs'
import { GroupRow } from './parts'
import { BoardBySwitch, GroupBoard, StateBoard, ViewSwitch } from './views'

import type { AreaGroupView, AreaTask } from './model'
import type { AreaView, BoardBy } from './view-state'
import type { ServerProject } from '../projects/contract'
import type { ConversationLifecycleFilter } from '../conversation-lifecycle/contract'

/** A project: the person's groups, then Loose when something sits in no group. */
export function GroupListView({
  teamId,
  project,
  views,
  view,
  onView,
  now,
  onAct,
  onMove,
  onChanged,
  onNavigate,
  actions,
}: {
  teamId: string
  project: ServerProject
  views: AreaGroupView[]
  view: AreaView
  onView: (view: AreaView) => void
  now: number
  onAct: (task: AreaTask) => void
  onMove: (task: AreaTask, to: string | null) => void
  onChanged: () => Promise<unknown>
  onNavigate: (filter: string) => void
  /** More project actions beside New group, such as talking to its captain. */
  actions?: ReactNode
}) {
  const [adding, setAdding] = useState(false)
  const [by, setBy] = useState<BoardBy>('state')
  const [lifecycleFilter, setLifecycleFilter] = useState<ConversationLifecycleFilter>('active')
  const lifecyclePref = useConversationLifecycleEnabled()
  const lifecycleOn =
    lifecyclePref && views.some((group) => group.tasks.some((task) => task.lifecycle !== undefined))
  const filteredViews = lifecycleOn
    ? views.map((group) => ({
        ...group,
        tasks: group.tasks.filter((task) => matchesLifecycle(task.lifecycle, lifecycleFilter)),
      }))
    : views
  const shown = filteredViews.filter((group) => group.id !== null || group.tasks.length > 0)
  const emptyMessage =
    lifecycleOn && lifecycleFilter !== 'active'
      ? t('No tasks to show.')
      : t('No tasks in this project yet.')

  return (
    <div className="projects-page">
      <Crumbs project={project} onNavigate={onNavigate} />
      <header className="projects-head">
        <h1>{project.name}</h1>
        {actions}
        <Button variant="secondary" size="sm" onClick={() => setAdding(true)}>
          <Plus aria-hidden className="size-4" />
          {t('New group')}
        </Button>
      </header>
      <BergaSuggestion teamId={teamId} projectId={project.id} views={views} onChanged={onChanged} />
      <div className="projects-toolbar">
        <ViewSwitch view={view} onChange={onView} />
        {view === 'board' && (
          <BoardDownload
            title={project.name}
            tasks={filteredViews.flatMap((group) => group.tasks)}
            groups={by === 'group' ? filteredViews : undefined}
          />
        )}
        {lifecycleOn && (
          <LifecycleFilterSwitch value={lifecycleFilter} onChange={setLifecycleFilter} />
        )}
        {view === 'board' && <BoardBySwitch by={by} onChange={setBy} />}
      </div>
      {view === 'board' ? (
        by === 'state' ? (
          <StateBoard
            tasks={filteredViews.flatMap((group) => group.tasks)}
            now={now}
            onAct={onAct}
            summary={{ teamId, projectId: project.id }}
            showLifecycle={lifecycleOn}
          />
        ) : (
          <GroupBoard
            views={filteredViews}
            now={now}
            onAct={onAct}
            onMove={onMove}
            summary={{ teamId, projectId: project.id }}
            showLifecycle={lifecycleOn}
          />
        )
      ) : (
        <div className={view === 'cards' ? 'projects-groupcards' : 'projects-card'}>
          {shown.map((group) => (
            <GroupRow
              key={group.id ?? 'loose'}
              group={group}
              onOpen={() => onNavigate(`${project.id}/${group.id ?? 'loose'}`)}
            />
          ))}
        </div>
      )}
      {filteredViews.every((view) => view.tasks.length === 0) && (
        <p className="projects-empty">{emptyMessage}</p>
      )}
      {adding && (
        <NameDialog
          title={t('New group')}
          initial=""
          onClose={() => setAdding(false)}
          onSave={(name) => createGroup(teamId, project.id, name).then(onChanged)}
        />
      )}
    </div>
  )
}
