// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { join } from 'node:path'

import { app, BrowserWindow } from 'electron'

import { stillCurrent } from '../../account-request.ts'
import { callJson, teamQuery } from '../../agent/http.ts'
import { normalizedApi } from '../../auth/accounts.ts'
import { listAccountConfigs } from '../../auth/config.ts'
import { requestContext } from '../../auth/request-context.ts'
import { authSession } from '../../auth-session.ts'
import { RETURN_REMINDER_CHANGED } from '../../../shared/mexerica/return-reminder.ts'
import { appWindow } from '../app-window.ts'

import { reminderStore } from './store.ts'

import type { SignedIn } from '../../account-request.ts'
import type { AccountContext } from '../../auth-session.ts'
import type { ReminderRequest, ReminderScope } from '../../../shared/mexerica/return-reminder.ts'
import type { IpcMainInvokeEvent } from 'electron'

let opened: ReturnType<typeof reminderStore> | undefined

function store() {
  opened ??= reminderStore(join(app.getPath('userData'), 'return-reminders.json'))

  return opened
}
const accountKey = (account: AccountContext) => `${account.userId}@${normalizedApi(account.api)}`
const validId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 200

function notify(account?: string, sessionId?: string, forgotten = false) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed())
      win.webContents.send(RETURN_REMINDER_CHANGED, account, sessionId, forgotten)
  }
}

export async function forgetSignedOutReminders() {
  try {
    const accounts = await listAccountConfigs()

    store().forgetAccounts(new Set(accounts.map(({ key }) => key)))
    notify()
  } catch {
    // Try again the next time the app opens or the account changes.
  }
}

authSession.subscribe((next, previous) => {
  if (previous.userId && accountKey(next) !== accountKey(previous))
    notify(accountKey(previous), undefined, true)
  void forgetSignedOutReminders()
})

export function forgetConversationReminder(
  account: AccountContext,
  sessionId: string,
  teamId?: string,
) {
  if (!account.userId) return
  const key = accountKey(account)

  try {
    store().forgetConversation(key, sessionId, teamId)
  } catch {
    // The conversation is unavailable regardless of local storage.
  }
  notify(key, sessionId, true)
}

export const refusesReminderConversation = (error: unknown) =>
  ['forbidden', 'not_found'].includes(String((error as { code?: unknown } | null)?.code))

const confirmed = new WeakMap<AbortSignal, Map<string, number>>()

export async function confirmReminderConversations(account: SignedIn, teamId: string) {
  if (!account.userId || account.signal.aborted || !validId(teamId)) return
  const at = Date.now()
  const times = confirmed.get(account.signal) ?? new Map<string, number>()

  if (at - (times.get(teamId) ?? 0) < 60_000) return
  const pending = store().conversations(accountKey(account), teamId)

  if (pending.length === 0) return
  times.set(teamId, at)
  confirmed.set(account.signal, times)

  for (const sessionId of pending) {
    if (account.signal.aborted) return
    try {
      await callJson(
        'GET',
        `/agent/conversations/${encodeURIComponent(sessionId)}${teamQuery(teamId)}&messages=omit&runtimeState=omit`,
        undefined,
        5_000,
        account,
      )
    } catch (error) {
      if (!account.signal.aborted && refusesReminderConversation(error))
        forgetConversationReminder(account, sessionId, teamId)
    }
  }
}

export const returnReminderChannels = {
  'mexerica:returnReminder': async (
    event: IpcMainInvokeEvent,
    expectedAccount: string,
    scope: ReminderScope,
    request: ReminderRequest,
  ) => {
    const sender = appWindow(event)

    if (!sender || !scope || !validId(scope.teamId) || !validId(scope.sessionId) || !request)
      return null
    const account = await requestContext()

    stillCurrent(account)
    if (
      !account.token ||
      account.userId !== scope.userId ||
      accountKey(account) !== expectedAccount
    )
      return null
    const address = [expectedAccount, scope.teamId, scope.sessionId] as const
    const local = store()
    const changed = <T>(value: T): T => {
      if (value) notify(expectedAccount, scope.sessionId)

      return value
    }

    switch (request.action) {
      case 'read':
        return local.read(address)
      case 'leave':
        return local.leave(address)
      case 'take':
        return BrowserWindow.fromWebContents(sender)?.isFocused()
          ? changed(local.take(address))
          : null
      case 'save':
        return (
          typeof request.text === 'string' &&
          (request.expected === null || typeof request.expected === 'string') &&
          changed(local.save(address, request.text, request.expected))
        )
      case 'remove':
        return (
          typeof request.expected === 'string' && changed(local.remove(address, request.expected))
        )
    }

    return null
  },
}
