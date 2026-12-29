import { withCrossWindowLock } from '../../lib/session-history/store.ts'
import { isReturn } from '../where-you-left-off/rule.ts'

export type ReminderScope = { userId: string; teamId: string; sessionId: string }
export type ReturnReminder = { id: string; text: string; createdAt: number; leftAt?: number }

export const RETURN_REMINDER_LIMIT = 500
const CHANGED = 'mexerica:return-reminder'
const keyOf = ({ userId, teamId, sessionId }: ReminderScope) =>
  `mexerica.returnReminder.${JSON.stringify([userId, teamId, sessionId])}`

function get(key: string): ReturnReminder | null {
  const raw = localStorage.getItem(key)

  if (!raw) return null
  const value = JSON.parse(raw) as Partial<ReturnReminder> | null

  return value &&
    typeof value.id === 'string' &&
    typeof value.text === 'string' &&
    Number.isFinite(value.createdAt)
    ? (value as ReturnReminder)
    : null
}

function set(key: string, reminder: ReturnReminder | null) {
  const raw = reminder ? JSON.stringify(reminder) : null

  if (raw === null) localStorage.removeItem(key)
  else localStorage.setItem(key, raw)
  if (localStorage.getItem(key) !== raw) throw new Error('Reminder storage unavailable')
  if (typeof window !== 'undefined') window.dispatchEvent(new window.Event(CHANGED))
}

export const readReminder = (scope: ReminderScope) => get(keyOf(scope))

export function subscribeReminders(listener: () => void) {
  window.addEventListener(CHANGED, listener)
  window.addEventListener('storage', listener)

  return () => {
    window.removeEventListener(CHANGED, listener)
    window.removeEventListener('storage', listener)
  }
}

export function saveReminder(
  scope: ReminderScope,
  text: string,
  expected: string | null,
  at = Date.now(),
) {
  const key = keyOf(scope)

  return withCrossWindowLock(key, async () => {
    if ((get(key)?.id ?? null) !== expected) return false
    const content = text.trim()

    if (!content || content.length > RETURN_REMINDER_LIMIT) return false
    set(key, { id: crypto.randomUUID(), text: content, createdAt: at })

    return true
  })
}

export function removeReminder(scope: ReminderScope, expected: string) {
  const key = keyOf(scope)

  return withCrossWindowLock(key, async () => {
    if (get(key)?.id !== expected) return false
    set(key, null)

    return true
  })
}

export function leaveReminder(scope: ReminderScope, at: number) {
  const key = keyOf(scope)

  return withCrossWindowLock(key, async () => {
    const reminder = get(key)

    if (reminder && reminder.createdAt <= at && (reminder.leftAt ?? -Infinity) < at)
      set(key, { ...reminder, leftAt: at })
  })
}

export function takeReminder(scope: ReminderScope, at: number, looking: () => boolean) {
  const key = keyOf(scope)

  return withCrossWindowLock(key, async () => {
    if (!looking()) return null
    const reminder = get(key)

    if (
      !reminder ||
      reminder.leftAt === undefined ||
      reminder.leftAt < reminder.createdAt ||
      !isReturn({ at: reminder.leftAt }, at)
    )
      return null
    set(key, null)

    return reminder
  })
}
