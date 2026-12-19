import { t } from '../../i18n'

import type { Reply } from './contract'
import type { usePersonalTasks } from './usePersonalTasks'

type Tasks = ReturnType<typeof usePersonalTasks>

function loadMessage(tasks: Tasks) {
  if (tasks.load.kind === 'denied') return t('My tasks is not available for this account and team.')
  if (!tasks.online || tasks.load.kind === 'unreachable')
    return t('My tasks needs a connection. No tasks are saved on this device.')

  return t('Loading my tasks…')
}

export function TasksPlaceholder({ tasks }: { tasks: Tasks }) {
  return (
    <section className="personal-tasks-placeholder" aria-label={t('My tasks')}>
      <h1>{t('My tasks')}</h1>
      <p role="status">{loadMessage(tasks)}</p>
      {tasks.load.kind !== 'loading' && (
        <button type="button" disabled={!tasks.online} onClick={() => void tasks.reload()}>
          {t('Try again')}
        </button>
      )}
    </section>
  )
}

function errorCopy(error: Extract<Reply, { ok: false }>) {
  switch (error.code ?? '') {
    case 'personal_tasks_conflict':
    case 'personal_tasks_expired':
      return t('This view was out of date. Reopen the editor before trying again.')
    case 'personal_tasks_list_not_empty':
      return t('This list has tasks. Move them to Inbox before deleting the list.')
    case 'personal_tasks_clock':
      return error.offsets?.length
        ? t('This local time occurs twice. Choose its UTC offset.')
        : t('This local time does not exist in the selected time zone.')
    case 'personal_tasks_capacity':
      return t('You have reached the personal tasks pilot limit.')
    default:
      return t('The change could not be saved.')
  }
}

export function ChangesNotice({
  tasks,
  closeAfterRetry,
}: {
  tasks: Tasks
  closeAfterRetry: () => void
}) {
  if (tasks.busy) return <p role="status">{t('Saving to the server…')}</p>
  const stale = tasks.online && tasks.load.kind === 'ready' && tasks.load.stale
  const refresh = stale && (
    <>
      <p>{t('This list may be out of date. Refresh it before saving.')}</p>
      <button type="button" onClick={() => void tasks.reload()}>
        {t('Try again')}
      </button>
    </>
  )

  if (tasks.pending)
    return (
      <div className="personal-task-notice" role="status">
        <p>
          {t(
            'The server did not confirm the change. Retry before closing; there is no offline queue.',
          )}
        </p>
        {refresh}
        <button
          type="button"
          disabled={!tasks.canWrite}
          onClick={() => {
            void tasks.retry().then((ok) => {
              if (ok) closeAfterRetry()
            })
          }}
        >
          {t('Retry same change')}
        </button>
        <button
          type="button"
          onClick={() => {
            tasks.clear()
            if (tasks.online) void tasks.reload()
          }}
        >
          {t('Stop retrying')}
        </button>
      </div>
    )
  if (!tasks.online)
    return (
      <p className="personal-task-notice" role="status">
        {t('You are offline. Changes are not saved or queued.')}
      </p>
    )
  if (stale)
    return (
      <div className="personal-task-notice" role="status">
        {refresh}
      </div>
    )
  if (tasks.error)
    return (
      <p role="alert" className="personal-task-notice">
        {errorCopy(tasks.error)}
      </p>
    )

  return null
}
