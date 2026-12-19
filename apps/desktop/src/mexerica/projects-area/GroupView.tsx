// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ArrowUp, FileText, Pencil, Trash2 } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { startNextTaskIn } from '../../lib/taskProjects'
import { BergaFace } from '../berga/Welcome'
import { localProjectFolder, renameGroup } from '../projects/client'

import { Crumbs, DeleteGroupDialog, NameDialog } from './dialogs'
import { openGroupDeliverables } from './deliverables/navigation'
import { tasksText } from './labels'
import { countStates } from './model'
import { StateSummary, TaskRow } from './parts'
import { keepScroll } from './view-state'
import { StateBoard, TaskCards, ViewSwitch } from './views'

import type { AreaGroupView, AreaTask } from './model'
import type { AreaView } from './view-state'
import type { ServerProject } from '../projects/contract'

/** One group: what waits for the person first, one action per task, and a field to ask for more. */
export function GroupView({
  teamId,
  project,
  group,
  views,
  view,
  onView,
  now,
  onAct,
  onChanged,
  onNavigate,
  onMove,
  onOpenAgentChat,
  deliverables,
}: {
  teamId: string
  project: ServerProject
  group: AreaGroupView
  views: AreaGroupView[]
  view: AreaView
  onView: (view: AreaView) => void
  now: number
  onAct: (task: AreaTask) => void
  onChanged: () => Promise<unknown>
  onNavigate: (filter: string) => void
  onMove: (task: AreaTask, groupId: string | null) => void
  onOpenAgentChat: (prompt: string, options?: { send?: boolean }) => void
  deliverables?: boolean
}) {
  const [dialog, setDialog] = useState<'rename' | 'delete' | null>(null)
  const [ask, setAsk] = useState('')
  const [onlyWaiting, setOnlyWaiting] = useState(false)
  const waitingRef = useRef<HTMLButtonElement>(null)
  const restoreRef = useRef<(() => void) | null>(null)
  const tasks = onlyWaiting ? group.tasks.filter((task) => task.state === 'waiting') : group.tasks
  const act = onAct

  useLayoutEffect(() => {
    if (onlyWaiting || !restoreRef.current) return
    restoreRef.current()
    restoreRef.current = null
    waitingRef.current?.focus()
  }, [onlyWaiting])
  const toggleWaiting = () => {
    if (!onlyWaiting) restoreRef.current = keepScroll(waitingRef.current)
    setOnlyWaiting(!onlyWaiting)
  }
  // A new task here starts in this project and is born in this group.
  const send = () => {
    const text = ask.trim()

    if (!text) return
    localProjectFolder(teamId, project.folder).then(
      (path) => {
        startNextTaskIn(teamId, path, project.name, project.id, group.id ?? undefined)
        onOpenAgentChat(text, { send: true })
        setAsk('')
      },
      (error: unknown) => toast.apiError(t('Could not open the project'), error),
    )
  }

  return (
    <div className="projects-page">
      <Crumbs project={project} group={group.name} onNavigate={onNavigate} />
      <header className="projects-head">
        <h1>{group.name}</h1>
        <span className="projects-head-actions">
          {deliverables && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                openGroupDeliverables(
                  teamId,
                  project.id,
                  group.tasks.flatMap((task) => (task.sessionId ? [task.sessionId] : [])),
                  group.name,
                )
              }
            >
              <FileText aria-hidden className="size-3.5" />
              {t('Deliverables')}
            </Button>
          )}
          {group.id && (
            <>
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('Rename group')}
                onClick={() => setDialog('rename')}
              >
                <Pencil aria-hidden className="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('Delete group')}
                onClick={() => setDialog('delete')}
              >
                <Trash2 aria-hidden className="size-4" />
              </Button>
            </>
          )}
          <span className="text-sm text-tertiary">{tasksText(group.tasks.length)}</span>
        </span>
      </header>
      <StateSummary
        counts={countStates(group.tasks)}
        waitingFilter={{ active: onlyWaiting, onToggle: toggleWaiting, ref: waitingRef }}
      />
      {onlyWaiting && (
        <p className="projects-filter">
          {t('Showing only what waits for you')}
          <button type="button" className="projects-act" onClick={toggleWaiting}>
            {t('Clear filter')}
          </button>
        </p>
      )}
      <ViewSwitch view={view} onChange={onView} />
      <form
        className="projects-ask"
        onSubmit={(event) => {
          event.preventDefault()
          send()
        }}
      >
        <BergaFace />
        <input
          className="focus-visible:outline-none"
          aria-label={t('What do you want to do?')}
          placeholder={t('What do you want to do?')}
          value={ask}
          maxLength={8000}
          onChange={(event) => setAsk(event.target.value)}
        />
        <button type="submit" className="plugin-button primary" disabled={!ask.trim()}>
          <ArrowUp aria-hidden className="size-4" />
          {t('Ask')}
        </button>
      </form>
      {tasks.length === 0 ? (
        <p className="projects-empty">
          {onlyWaiting
            ? t('Nothing waits for you in this group.')
            : t('No tasks in this group yet.')}
        </p>
      ) : view === 'cards' ? (
        <TaskCards
          tasks={tasks}
          now={now}
          onAct={act}
          move={{ groups: views, current: group.id, onMove }}
        />
      ) : view === 'board' ? (
        <StateBoard tasks={tasks} now={now} onAct={act} />
      ) : (
        <ol className="projects-card projects-tasks">
          {tasks.map((task) => (
            <TaskRow
              key={task.ref}
              task={task}
              groups={views}
              currentGroup={group.id}
              onAct={act}
              onMove={onMove}
              now={now}
            />
          ))}
        </ol>
      )}
      {dialog === 'rename' && group.id && (
        <NameDialog
          title={t('Rename group')}
          initial={group.name}
          onClose={() => setDialog(null)}
          onSave={(name) => renameGroup(teamId, project.id, group.id!, name).then(onChanged)}
        />
      )}
      {dialog === 'delete' && group.id && (
        <DeleteGroupDialog
          teamId={teamId}
          projectId={project.id}
          groupId={group.id}
          onClose={() => setDialog(null)}
          onDeleted={() => {
            setDialog(null)
            onNavigate(project.id)

            return onChanged()
          }}
        />
      )}
    </div>
  )
}
