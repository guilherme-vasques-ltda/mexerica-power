// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { accountLeft, accountScoped } from '../../app/accountStorage.ts'

import type { ReminderRequest, ReminderScope } from '../../../shared/mexerica/return-reminder.ts'

export const reminderAccount = () => (accountLeft() ? '' : accountScoped('').slice(1))
export const requestReminder = (scope: ReminderScope, request: ReminderRequest) => {
  const account = reminderAccount()

  return account
    ? (window.api?.mexericaReturnReminder?.(account, scope, request) ?? Promise.resolve(null))
    : Promise.resolve(null)
}
