import { locale, t } from '../../i18n'

import type { SharedTask } from './contract'

export const status = (item: SharedTask) =>
  ({
    todo: t('To do'),
    doing: t('In progress'),
    done: t('Completed|shared-task'),
    cancelled: t('Cancelled|shared-task'),
  })[item.status]

export const closed = (item: SharedTask) => item.status === 'done' || item.status === 'cancelled'

export const date = (value: string) => new Date(value).toLocaleString(locale)
