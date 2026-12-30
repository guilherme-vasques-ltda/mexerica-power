import { t } from '../../i18n'

import type { Reply } from './contract'

/** The server says only that something is missing; this one names the list. */
export const LIST_GONE = 'personal_tasks_list_gone'

/** What a refused change says to the person. */
export function errorCopy(error: Extract<Reply, { ok: false }>) {
  switch (error.code ?? '') {
    case 'personal_tasks_conflict':
    case 'personal_tasks_expired':
    case 'personal_tasks_notice_closed':
    case 'personal_tasks_notices_off':
      return t('This view was out of date. Reopen the editor before trying again.')
    case 'not_found':
      return t('The task changed or is no longer available. Review its current state.')
    case LIST_GONE:
      return t('This project or list is no longer there. Choose another one.')
    case 'personal_tasks_list_not_empty':
      return t('This list has tasks. Move them to Inbox before deleting the list.')
    case 'personal_tasks_clock':
      return error.offsets?.length
        ? t('This local time occurs twice. Choose its UTC offset.')
        : t('This local time does not exist in the selected time zone.')
    case 'personal_tasks_blocks_full':
      return t('Too much time is reserved. Remove some of it first.')
    case 'personal_tasks_capacity':
      return t('You have reached the personal tasks pilot limit.')
    default:
      return t('The change could not be saved.')
  }
}
