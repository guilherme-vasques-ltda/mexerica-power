import { t } from '../../i18n'

import type { Reply } from './contract'

/** What a refused change says to the person. */
export function errorCopy(error: Extract<Reply, { ok: false }>) {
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
    case 'personal_tasks_blocks_full':
      return t('Too much time is reserved. Remove some of it first.')
    case 'personal_tasks_capacity':
      return t('You have reached the personal tasks pilot limit.')
    default:
      return t('The change could not be saved.')
  }
}
