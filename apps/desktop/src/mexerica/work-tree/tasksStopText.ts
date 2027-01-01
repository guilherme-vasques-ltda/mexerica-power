import { t } from '../../i18n'

export const tasksStopText = (count: number) =>
  count === 1
    ? t('1 task stops. What is done stays.')
    : t('{count} tasks stop. What is done stays.', { count })
