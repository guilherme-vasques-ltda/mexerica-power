import type { Block } from './blocks'
import type { CompletionNotice } from './completion-notices'
import type { MeetingLink } from './meeting-links'
import type { Item, List } from './model'
import type { PlanLog } from './week'

export const RECEIPT_WINDOW_MS = 86_400_000
export const MAX_RECEIPTS = 4_000
export const MAX_LISTS = 50
export const MAX_ITEMS = 500

/** Optional additions are absent from older records. */
export type Snapshot = {
  revision: number
  lists: List[]
  items: Item[]
  blocks?: Block[]
  completionNotices?: CompletionNotice[]
}
export type Result = { revision: number }
type Receipt = { opId: string; fingerprint: string; result: Result }
export type RecordState = Snapshot & {
  receipts: Receipt[]
  meetingLinks?: MeetingLink[]
  planLog?: PlanLog
}
export const emptySnapshot = (): Snapshot => ({ revision: 0, lists: [], items: [] })
