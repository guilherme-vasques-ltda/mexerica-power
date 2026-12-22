// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { changesOf } from '../../act-alone/acted.ts'
import { ALONE_KINDS } from '../../act-alone/types.ts'
import { isRaw, list, optional, present, strings, text } from '../parse-raw.ts'

import { HISTORY_KINDS, HISTORY_OUTCOMES } from './history-types.ts'

import type { Raw } from '../parse-raw.ts'
import type { HistoryApproval, HistoryEntry, HistoryPage } from './history-types.ts'

const APPROVALS: readonly HistoryApproval[] = ['person', 'rule', 'chat']

function parseEntry(raw: Raw): HistoryEntry | null {
  const id = text(raw.id)
  const at = text(raw.at)
  const kind = HISTORY_KINDS.find((each) => each === raw.kind)

  if (!id || !at || !kind || Number.isNaN(Date.parse(at))) return null
  const approval = APPROVALS.find((each) => each === raw.approval)
  const subject = ALONE_KINDS.find((each) => each === raw.subject)
  const changes = changesOf(raw.changes)

  return optional(
    {
      id,
      at,
      kind,
      // A state this app does not know is never shown as done.
      outcome: HISTORY_OUTCOMES.find((each) => each === raw.outcome) ?? 'unconfirmed',
      title: text(raw.title) ?? '',
      ...(approval ? { approval } : {}),
      ...(subject ? { subject } : {}),
      ...(changes ? { changes } : {}),
    },
    raw,
    ['botId', 'botName', 'detail', 'action', 'service', 'project', 'sessionId', 'undoId'],
  )
}

const days = (value: unknown) => (typeof value === 'number' && value > 0 ? value : undefined)

export function parseHistory(value: unknown): HistoryPage {
  if (!isRaw(value) || !Array.isArray(value.entries)) throw new Error('Invalid history')
  const kept = isRaw(value.retentionDays) ? value.retentionDays : {}
  const unavailable = strings(value.unavailable)

  return {
    entries: list(value.entries).map(parseEntry).filter(present),
    nextCursor: text(value.nextCursor) ?? null,
    unavailable: HISTORY_KINDS.filter((kind) => unavailable.includes(kind)),
    bots: list(value.bots)
      .map((bot) => ({ botId: text(bot.botId) ?? '', name: text(bot.name) ?? '' }))
      .filter((bot) => bot.botId),
    retentionDays: {
      reply: days(kept.reply),
      plugin: days(kept.plugin),
      change: days(kept.change),
    },
  }
}
