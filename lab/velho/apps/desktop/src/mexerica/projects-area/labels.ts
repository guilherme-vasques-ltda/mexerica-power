// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n/index.ts'

import type { TaskState } from './model.ts'

/** "3 doing", in the app's language, with its own singular. */
export function countText(state: TaskState, count: number) {
  const one = count === 1

  switch (state) {
    case 'waiting':
      return one ? t('1 waiting for you') : t('{count} waiting for you', { count })
    case 'working':
      return one ? t('1 doing') : t('{count} doing', { count })
    case 'done':
      return one ? t('1 done|task') : t('{count} done', { count })
    case 'stopped':
      return one ? t('1 stopped') : t('{count} stopped', { count })
    case 'failed':
      return one ? t('1 with an error') : t('{count} with errors', { count })
  }
}

export const tasksText = (count: number) =>
  count === 1 ? t('1 task') : t('{count} tasks', { count })
