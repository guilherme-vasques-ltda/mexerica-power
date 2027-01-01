// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export const RETURN_REMINDER_AWAY_MS = 30 * 60_000
export const RETURN_REMINDER_LIMIT = 500
export const RETURN_REMINDER_CHANGED = 'mexerica:returnReminderChanged'

export type ReminderScope = { userId: string; teamId: string; sessionId: string }
export type ReturnReminder = { id: string; text: string; createdAt: number; leftAt?: number }

export type ReminderRequest =
  | { action: 'read' | 'leave' | 'take' }
  | { action: 'remove'; expected: string }
  | { action: 'save'; expected: string | null; text: string }

export type ReturnReminderApi = {
  mexericaReturnReminder(
    account: string,
    scope: ReminderScope,
    request: ReminderRequest,
  ): Promise<ReturnReminder | boolean | null>
  onReturnReminderChanged(
    callback: (account?: string, sessionId?: string, forgotten?: boolean) => void,
  ): () => void
}
