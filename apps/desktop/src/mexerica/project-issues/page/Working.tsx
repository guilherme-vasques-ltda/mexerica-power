// What is happening now: the Tasks on this issue, their Agents and pull requests.
import { LoaderCircle } from 'lucide-react'
import { useState } from 'react'

import { AgentAvatar } from '../../../components/agent/AgentAvatar'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { useBoard } from '../context'
import { taskWord } from '../copy'

import { PullLine } from './PullLine'
import { StartDialog } from './StartDialog'

import type { Issue, IssueTask } from '../../../../shared/mexerica/project-issues/model'

function Row({ task, onOpenTask }: { task: IssueTask; onOpenTask?: (sessionId: string) => void }) {
  const { bots, running } = useBoard()
  const live = running.has(task.sessionId)

  return (
    <div className="border-line-control/60 py-2 [&+&]:border-t">
      <div className="flex items-center gap-3">
        {task.bot && (
          <AgentAvatar
            agentId={task.bot.id}
            {...bots.get(task.bot.id)}
            size={34}
            showBadge={false}
          />
        )}
        <span className="min-w-0 flex-1">
          <strong className="block truncate text-[13px] font-semibold text-main" dir="auto">
            {task.title}
          </strong>
          <small className="block truncate text-[12.5px] text-secondary">
            <b className={live ? 'font-semibold text-status-success' : 'font-normal'}>
              {live && (
                <span className="me-1.5 inline-block h-2 w-2 animate-pulse rounded-full bg-current motion-reduce:animate-none" />
              )}
              {taskWord(task.status, live)}
            </b>
            {task.bot && ` · ${task.bot.name}`}
          </small>
        </span>
        {onOpenTask && (
          <Button
            variant="secondary"
            size="sm"
            aria-label={t('Open the Task {title}', { title: task.title })}
            onClick={() => onOpenTask(task.sessionId)}
          >
            {t('Open|verb')}
          </Button>
        )}
      </div>
      {task.pulls.map((pull) => (
        <PullLine key={pull.key} pull={pull} />
      ))}
    </div>
  )
}

export function Working({
  issue,
  below,
  writes,
  onOpenTask,
  onOpen,
}: {
  issue: Issue
  /** The sub-issues on screen, to say which have an Agent working. */
  below: Issue[]
  writes: boolean
  onOpenTask?: (sessionId: string) => void
  onOpen: (issueId: string) => void
}) {
  const { at, bots, tasks, running, canWrite } = useBoard()
  const [starting, setStarting] = useState(false)
  const mine = tasks.get(issue.id) ?? []
  const busy = below.filter((each) =>
    tasks.get(each.id)?.some((task) => running.has(task.sessionId)),
  )
  const under = busy.length > 0 && (
    <p className="flex flex-wrap items-center gap-1.5 border-t border-line-control/60 py-2 text-[13px] text-secondary">
      <LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />
      {t('Also in the sub-issues')}
      {busy.map((each) => (
        <Button key={each.id} variant="ghost" size="xs" onClick={() => onOpen(each.id)}>
          {each.identifier}
        </Button>
      ))}
    </p>
  )

  if (!mine.length)
    return (
      <section
        aria-label={t('Tasks on this issue')}
        className="mt-3.5 rounded-2xl border border-line-control bg-surface-panel px-3.5"
      >
        <div className="flex items-center gap-3 py-2.5 text-[13px] text-secondary">
          <span className="min-w-0 flex-1">
            {writes
              ? t(
                  'No Agent is working here. Whoever starts moves the issue, comments and links the pull request on its own.',
                )
              : t('No Agent is working here. The Agent does not write to Linear for you.')}
          </span>
          {canWrite && (
            <Button size="sm" onClick={() => setStarting(true)}>
              {t('Start Task')}
            </Button>
          )}
        </div>
        {under}
        {starting && (
          <StartDialog
            at={at}
            faces={bots}
            issue={issue}
            onClose={() => setStarting(false)}
            onStarted={(sessionId) => {
              setStarting(false)
              onOpenTask?.(sessionId)
            }}
          />
        )}
      </section>
    )

  return (
    <section
      aria-label={t('Tasks on this issue')}
      className="mt-3.5 rounded-2xl border border-line-control bg-surface-panel px-3.5"
    >
      {mine.map((task) => (
        <Row key={task.sessionId} task={task} onOpenTask={onOpenTask} />
      ))}
      {under}
    </section>
  )
}
