// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n/index.ts'
import { ago } from '../bot-bridge/connectionState.ts'
import { isToolApprovalRow } from '../../views/inbox/inboxItems.ts'

import type { InboxQuestion } from '../../views/inbox/inboxItems.ts'

/**
 * Categories that authorize something instead of asking a question: a risky
 * action, or handing a computer over. A secret, a connection and a risk
 * tradeoff stay questions. An unknown category stays one too, so an older
 * server is not emptied.
 */
const AUTHORIZATION = new Set(['approval', 'computer'])

const askedAt = (row: InboxQuestion) => Date.parse(row.request.askedAt)

/**
 * Questions in rows the search already filtered. Tool approvals and
 * authorization categories are out. A time that does not parse never wins.
 * Snoozed, closed and expired rows are already gone from this list.
 */
export function waitingQuestions(rows: readonly InboxQuestion[]): InboxQuestion[] {
  return rows.filter(
    (row) =>
      !isToolApprovalRow(row) &&
      !AUTHORIZATION.has(row.request.category) &&
      !Number.isNaN(askedAt(row)),
  )
}

/** The eligible question with the smallest askedAt. A tie goes to the smaller id. */
export function oldestQuestion(rows: readonly InboxQuestion[]): InboxQuestion | undefined {
  return waitingQuestions(rows).reduce<InboxQuestion | undefined>((best, row) => {
    if (!best) return row
    const byTime = askedAt(row) - askedAt(best)

    if (byTime !== 0) return byTime < 0 ? row : best

    return row.request.id.localeCompare(best.request.id) < 0 ? row : best
  }, undefined)
}

/** "Oldest · 2 days ago", or only among the loaded rows when the listing stopped early. */
export function oldestLabel(
  askedAtIso: string,
  now: number,
  language: string,
  loadedOnly: boolean,
) {
  const time = ago(askedAtIso, now, language)

  return loadedOnly
    ? t('Oldest of the loaded ones · {time}', { time })
    : t('Oldest · {time}', { time })
}
