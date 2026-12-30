export type QuotaScheduleScope = { teamId: string; userId: string; sessionId: string }
export type QuotaScheduleItem = {
  messageId: string
  resetAt: string
  text?: string
  status: 'waiting' | 'starting' | 'dispatching' | 'sent' | 'cancelled' | 'failed' | 'uncertain'
}
export type QuotaScheduleView = {
  items: QuotaScheduleItem[]
  offer: { token: string; resetAt: string } | null
}
export type QuotaScheduleRemoval =
  | { kind: 'cancel'; messageId: string }
  | { kind: 'dismiss'; messageId: string; status: 'sent' | 'failed' | 'uncertain' }
export type QuotaScheduleOperation =
  | { kind: 'list' }
  | { kind: 'schedule'; messageId: string; offer: string; text: string }
  | QuotaScheduleRemoval

export type QuotaScheduleAPI = (
  scope: QuotaScheduleScope,
  operation: QuotaScheduleOperation,
) => Promise<QuotaScheduleView | QuotaScheduleItem | { ok: true }>
