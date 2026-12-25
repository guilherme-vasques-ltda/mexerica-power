import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { clockLabel, useClockPresentation } from '../clock-format/preference'

import { todoistProblemText } from './copy'
import { HeldTasks } from './HeldTasks'
import { listName } from './names'
import { SyncConflicts } from './SyncConflicts'
import { SyncSetup } from './SyncSetup'
import { useDisconnectTodoist, useStartTodoist, useTodoistSync } from './use-todoist'

import type { TodoistLink, TodoistState } from '../../../shared/mexerica/todoist'

function statusText(link: TodoistLink) {
  if (link.state === 'paused') return t('Paused')
  if (link.running) return t('Syncing…')
  if (!link.syncedAt) return t('Starting…')

  return t('Last sync: {time}', {
    time: clockLabel(link.syncedAt, { dateStyle: 'short', timeStyle: 'short' }),
  })
}

/** The sync that is on: where it stands, what waits for the person, and stopping it. */
function SyncOn({
  teamId,
  link,
  lists,
}: {
  teamId: string
  link: TodoistLink
  lists: TodoistState['sync']['lists']
}) {
  const sync = useTodoistSync(teamId)
  const [stopping, setStopping] = useState(false)
  const paused = link.state === 'paused'
  /** What others wrote may be there: only a new preview goes on. */
  const wasShared = link.problem === 'project_shared'

  useClockPresentation()
  const busy = [sync.pause, sync.now, sync.resolve, sync.stop].some((each) => each.isPending)

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-[10rem] flex-1">
          <p className="break-words text-[13px] text-main">
            Todoist: {link.project.name} ↔ {t('My tasks')}: {listName(lists, link.listId)}
          </p>
          <p role="status" className="text-[12px] text-tertiary">
            {statusText(link)} · {t('Tasks in sync: {n}', { n: link.linked })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!paused && !wasShared && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              focusableWhenDisabled
              disabled={busy || link.running}
              onClick={() => sync.now.mutate(undefined)}
            >
              {t('Sync now')}
            </Button>
          )}
          {!wasShared && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              focusableWhenDisabled
              disabled={busy}
              onClick={() => sync.pause.mutate(!paused)}
            >
              {paused ? t('Resume') : t('Pause')}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            focusableWhenDisabled
            disabled={busy}
            onClick={() => setStopping(true)}
          >
            {t('Turn off sync')}
          </Button>
        </div>
      </div>
      {link.problem && (
        <p role="status" className="text-[12.5px] text-warning">
          {todoistProblemText(link.problem)}
          {wasShared &&
            ` ${t('To sync this project again, stop sharing it, turn off the sync and start over. You see what would be copied first.')}`}
        </p>
      )}
      <SyncConflicts
        conflicts={link.conflicts}
        busy={busy || link.running}
        onKeep={(answer) => sync.resolve.mutate(answer)}
      />
      {link.ended > 0 && (
        <p className="text-[12.5px] text-secondary">
          {t('Deleted or moved on one side: {n}. The other side was kept.', { n: link.ended })}
        </p>
      )}
      <HeldTasks held={link.held} />
      <p className="text-[12px] text-tertiary">
        {t('Completing a task here also completes its subtasks in Todoist.')}
      </p>
      <ConfirmDialog
        open={stopping}
        title={t('Turn off the sync?')}
        description={t(
          'No task is deleted. Each side keeps its own and stops following the other.',
        )}
        confirmLabel={t('Turn off sync')}
        onClose={() => setStopping(false)}
        onConfirm={() => {
          setStopping(false)
          sync.stop.mutate(undefined)
        }}
      />
    </div>
  )
}

/**
 * Keeping one Todoist project equal to one list of My tasks: a choice of its own, with its own
 * sign-in. Nothing here gives a Bot access, and connecting the Bots turns nothing on here.
 */
export function TodoistSync({ teamId, state }: { teamId: string; state: TodoistState }) {
  const { available, account, lists, link } = state.sync
  const start = useStartTodoist(teamId)
  const disconnect = useDisconnectTodoist(teamId)
  const [leaving, setLeaving] = useState(false)
  const reconnect = account?.status === 'reconnect'
  const signIn = (
    <Button
      type="button"
      size="sm"
      // One primary action on the page: the Bots' account asks first when both need it.
      variant={reconnect && state.bots?.status === 'active' ? 'primary' : 'secondary'}
      focusableWhenDisabled
      disabled={start.isPending}
      onClick={() => start.mutate({ purpose: 'sync' })}
    >
      {reconnect ? t('Sign in again') : t('Connect for sync')}
    </Button>
  )

  return (
    <section className="space-y-3 border-t border-line-control/55 pt-4">
      <div className="space-y-0.5">
        <h3 className="text-[13px] font-medium text-main">{t('Sync with My tasks')}</h3>
        <p className="text-[12.5px] text-secondary">
          {t(
            'Keeps one Todoist project and one list of My tasks equal, both ways, about every 2 minutes.',
          )}
        </p>
        <p className="text-[12px] text-tertiary">
          {t('It uses a separate sign-in and gives your Bots no access.')}
        </p>
      </div>
      {!available && (
        <p className="text-[12.5px] text-secondary">{todoistProblemText('tasks_off')}</p>
      )}
      {account && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="min-w-[10rem] flex-1 truncate text-[12.5px] text-secondary">
            {account.email}
          </span>
          {available && reconnect && signIn}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={disconnect.isPending}
            aria-label={t('Disconnect the sync account')}
            onClick={() => setLeaving(true)}
          >
            {t('Disconnect')}
          </Button>
        </div>
      )}
      {reconnect && !link && (
        <p role="status" className="text-[12.5px] text-warning">
          {todoistProblemText('reconnect')}
        </p>
      )}
      {link && <SyncOn teamId={teamId} link={link} lists={lists} />}
      {available && !account && signIn}
      {available && account && !reconnect && !link && <SyncSetup teamId={teamId} state={state} />}
      <ConfirmDialog
        open={leaving}
        title={t('Disconnect the sync account?')}
        description={t('The sync stops. No task is deleted in Todoist or in My tasks.')}
        confirmLabel={t('Disconnect')}
        destructive
        onClose={() => setLeaving(false)}
        onConfirm={() => {
          setLeaving(false)
          disconnect.mutate('sync')
        }}
      />
    </section>
  )
}
