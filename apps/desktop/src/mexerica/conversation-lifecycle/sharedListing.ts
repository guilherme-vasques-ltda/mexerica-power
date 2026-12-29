import { matchesLifecycle } from './contract.ts'

import type { AgentConversation } from '../../api/agent-types.ts'
import type { ConversationLifecycle, ConversationLifecycleFilter } from './contract.ts'

// A poll reads the first page of each listing, 100 rows (loadSidebarChats).
export const PAGE_ROWS = 100

/** One filter's rows, taken from the whole list. */
export type SharedListing = {
  rows: AgentConversation[]
  /** The filtered listing would read the same rows, so it need not be asked for. */
  complete: boolean
}

/**
 * The rows the server's lifecycle filter would list, from the whole list the Inbox badge polls
 * already. Undefined while the server does not say where it puts each row (`listedLifecycle`).
 */
export function sharedListing(
  whole: AgentConversation[] | undefined,
  filter: ConversationLifecycleFilter,
): SharedListing | undefined {
  if (!whole?.length || !whole.every((row) => row.listedLifecycle)) return undefined
  const rows = whole
    .filter((row) => matchesLifecycle(row.listedLifecycle, filter))
    // The two differ only by automatic completion; any other row stays the same object.
    .map((row) =>
      row.listedLifecycle?.automaticCompletion ? { ...row, lifecycle: row.listedLifecycle } : row,
    )

  // Past one page, a row left out takes the place of one the filtered page would have read.
  return { rows, complete: whole.length <= PAGE_ROWS || rows.length === whole.length }
}

/** A row whose lifecycle the server just changed, in the whole list and in what is taken from it. */
export const withLifecycle = (
  row: AgentConversation,
  lifecycle: ConversationLifecycle,
): AgentConversation => ({
  ...row,
  lifecycle,
  ...(row.listedLifecycle && { listedLifecycle: lifecycle }),
})
