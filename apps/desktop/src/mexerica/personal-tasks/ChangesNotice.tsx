import { t } from '../../i18n'

import type { Reply } from './contract'
import type { usePersonalTasks } from './usePersonalTasks'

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
  tasks: ReturnType<typeof usePersonalTasks>
  closeAfterRetry: () => void
}) {
  if (tasks.busy) return <p role="status">{t('Saving to the server…')}</p>
  if (tasks.pending)
    return (
      <div className="personal-task-notice" role="status">
        <p>
          {t(
            'The server did not confirm the change. Retry before closing; there is no offline queue.',
          )}
        </p>
        <button
          type="button"
          disabled={!tasks.online}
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
  if (tasks.error)
    return (
      <p role="alert" className="personal-task-notice">
        {errorCopy(tasks.error)}
      </p>
    )

  return null
}
