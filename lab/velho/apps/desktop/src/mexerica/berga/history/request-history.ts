// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { HISTORY_KINDS } from './history-types.ts'

import type { BergaHttpRequest } from '../types.ts'
import type { HistoryOperation } from './history-types.ts'

const ID = /^[\w.:-]{1,128}$/u
const CURSOR = /^[\w.:-]{1,240}$/u

/** Main's check on the history's only read: nothing but the named filters reaches the server. */
export function historyRequest(base: string, op: HistoryOperation): BergaHttpRequest {
  const filter = (op.filter ?? {}) as Record<string, unknown>
  const { since, bot, kind } = filter
  const cursor: unknown = op.cursor

  if (typeof since !== 'string' || !Number.isFinite(Date.parse(since)))
    throw new Error('Invalid period')
  const query = new URLSearchParams({ since: new Date(since).toISOString() })

  if (bot !== undefined) {
    if (typeof bot !== 'string' || !ID.test(bot)) throw new Error('Invalid id')
    query.set('bot', bot)
  }
  if (kind !== undefined) {
    const known = HISTORY_KINDS.find((each) => each === kind)

    if (!known) throw new Error('Invalid kind')
    query.set('kind', known)
  }
  if (cursor !== undefined) {
    if (typeof cursor !== 'string' || !CURSOR.test(cursor)) throw new Error('Invalid cursor')
    query.set('cursor', cursor)
  }

  return { method: 'GET', path: `${base}/history?${query.toString()}` }
}
