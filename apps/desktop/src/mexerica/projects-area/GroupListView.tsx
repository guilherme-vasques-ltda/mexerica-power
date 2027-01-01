// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Tabs } from '@base-ui/react/tabs'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import type { ReactNode } from 'react'

import { BoardDownload } from './BoardDownload'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { CloudWorkStatus } from '../computers/CloudWorkStatus'
import { matchesLifecycle } from '../conversation-lifecycle/contract'
import { LifecycleFilterSwitch } from '../conversation-lifecycle/LifecycleFilterSwitch'
import { useConversationLifecycleEnabled } from '../conversation-lifecycle/preference'
import { TabList } from '../project-issues/panel/TabList'
import { ProjectIssuesArea } from '../project-issues/ProjectIssuesArea'
import { createGroup } from '../projects/client'

import { BergaSuggestion } from './BergaSuggestion'
import { Crumbs, NameDialog } from './dialogs'
import { projectPlaceFilter } from './home/address'
import { GroupRow } from './parts'
import { BoardBySwitch, GroupBoard, StateBoard, ViewSwitch } from './views'

import type { AreaGroupView, AreaTask } from './model'
import type { AreaView, BoardBy } from './view-state'
import type { ServerProject } from '../projects/contract'
import type { ConversationLifecycleFilter } from '../conversation-lifecycle/contract'

/** A project: the person's groups, then Loose when something sits in no group, beside its issues. */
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
  issues,
  onOpenConversation,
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
  /** Only where the project offers its issues: whether they are open, and which one. */
  issues?: { open: boolean; issueId?: string }
  onOpenConversation: (sessionId: string) => void
}) {
  const [issueActions, setIssueActions] = useState<HTMLElement | null>(null)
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

  const go = (issueId?: string) =>
    onNavigate(projectPlaceFilter(project.id, { screen: 'issues', issueId }))
  const switches = (
    <>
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
    </>
  )
  // Under the tabs, so they stay in place from one to the other.
  const berga = (
    <BergaSuggestion teamId={teamId} projectId={project.id} views={views} onChanged={onChanged} />
  )
  const work = (
    <>
      {issues && berga}
      <CloudWorkStatus teamId={teamId} projectId={project.id} onOpen={onOpenConversation} />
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
    </>
  )

  return (
    <Tabs.Root
      value={issues?.open ? 'issues' : 'tasks'}
      onValueChange={(next) => (next === 'issues' ? go() : onNavigate(project.id))}
      className="projects-page"
      data-issues={issues?.open || undefined}
      data-issue={(issues?.open && issues.issueId) || undefined}
    >
      <Crumbs project={project} onNavigate={onNavigate} />
      <header className="projects-head">
        <h1 className={issues && 'min-w-0 truncate'} title={project.name}>
          {project.name}
        </h1>
        {actions}
        <Button variant="secondary" size="sm" onClick={() => setAdding(true)}>
          <Plus aria-hidden className="size-4" />
          {t('New group')}
        </Button>
      </header>
      {!issues && berga}
      <div className="projects-toolbar">
        {issues && <TabList />}
        {issues?.open ? (
          <div ref={setIssueActions} className="projects-toolbar-end" />
        ) : issues ? (
          <div className="projects-toolbar-end">{switches}</div>
        ) : (
          switches
        )}
      </div>
      {issues ? (
        <>
          <Tabs.Panel value="tasks" className="projects-work">
            {work}
          </Tabs.Panel>
          <Tabs.Panel value="issues" className="projects-issues">
            <ProjectIssuesArea
              teamId={teamId}
              projectId={project.id}
              issueId={issues.issueId ?? null}
              actionsIn={issueActions}
              onIssueChange={(id) => go(id ?? undefined)}
              onOpenTask={onOpenConversation}
            />
          </Tabs.Panel>
        </>
      ) : (
        work
      )}
      {adding && (
        <NameDialog
          title={t('New group')}
          initial=""
          onClose={() => setAdding(false)}
          onSave={(name) => createGroup(teamId, project.id, name).then(onChanged)}
        />
      )}
    </Tabs.Root>
  )
}
